import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, type Repository } from 'typeorm';
import { TrackingEvent } from './entities/tracking-event.entity.js';
import { TrackingPixel } from './entities/tracking-pixel.entity.js';
import { canSendFromServer } from './pixel-rules.js';
import { PLATFORM_SENDERS } from './platforms/index.js';
import { TrackingPixelsService } from './tracking-pixels.service.js';

/** Minutes to wait before attempt n+1. */
export const RETRY_DELAYS_MIN = [1, 5, 15, 60, 180];
export const MAX_ATTEMPTS = RETRY_DELAYS_MIN.length + 1;
/** Meta refuses events older than 7 days; the others are similar. */
const MAX_EVENT_AGE_MS = 6 * 24 * 60 * 60 * 1000;
const BATCH_SIZE = 25;
/** A claimed row is hidden this long, so a crashed worker's rows come back. */
const LEASE_MS = 2 * 60 * 1000;
const PURGE_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * Delivers the outbox. Rows are claimed with SKIP LOCKED, so several API
 * instances can run the dispatcher without sending an event twice.
 */
@Injectable()
export class TrackingDispatcherService implements OnApplicationBootstrap, OnApplicationShutdown {
    private readonly logger = new Logger(TrackingDispatcherService.name);
    private timer: NodeJS.Timeout | null = null;
    private running = false;
    private lastPurge = 0;

    constructor(
        @InjectRepository(TrackingEvent) private readonly events: Repository<TrackingEvent>,
        @InjectRepository(TrackingPixel) private readonly pixels: Repository<TrackingPixel>,
        private readonly pixelSettings: TrackingPixelsService,
        private readonly config: ConfigService,
    ) { }

    onApplicationBootstrap(): void {
        const seconds = Number(this.config.get('TRACKING_DISPATCH_INTERVAL_S') ?? 5);
        if (this.config.get('NODE_ENV') === 'test' || seconds <= 0) return;
        this.timer = setInterval(() => void this.tick(), seconds * 1000);
        this.timer.unref();
    }

    onApplicationShutdown(): void {
        if (this.timer) clearInterval(this.timer);
    }

    async tick(): Promise<number> {
        if (this.running) return 0;
        this.running = true;
        try {
            const ids = await this.claim();
            for (const id of ids) await this.deliver(id);
            if (Date.now() - this.lastPurge > PURGE_EVERY_MS) await this.purge();
            return ids.length;
        } catch (error) {
            this.logger.error(`Tracking dispatch failed: ${String(error)}`);
            return 0;
        } finally {
            this.running = false;
        }
    }

    private async claim(): Promise<string[]> {
        const rows: unknown = await this.events.query(
            `UPDATE "tracking_events" SET "nextAttemptAt" = now() + ($1 || ' milliseconds')::interval
             WHERE "id" IN (
               SELECT "id" FROM "tracking_events"
               WHERE "status" = 'PENDING' AND "nextAttemptAt" <= now()
               ORDER BY "nextAttemptAt" LIMIT $2
               FOR UPDATE SKIP LOCKED
             ) RETURNING "id"`,
            [String(LEASE_MS), BATCH_SIZE],
        );
        // node-postgres returns [rows, count] for UPDATE ... RETURNING through TypeORM.
        const list = Array.isArray(rows) && Array.isArray(rows[0]) ? (rows[0] as { id: string }[]) : (rows as { id: string }[]);
        return list.map((row) => row.id);
    }

    private async deliver(id: string): Promise<void> {
        const event = await this.events.findOne({ where: { id }, relations: { pixel: true } });
        if (!event || event.status !== 'PENDING') return;
        const pixel = event.pixel;

        if (!pixel || !canSendFromServer(pixel)) {
            await this.events.update(id, { status: 'SKIPPED', lastError: 'The pixel is off or its server events are not set up.' });
            return;
        }
        if (Date.now() - event.createdAt.getTime() > MAX_EVENT_AGE_MS) {
            await this.events.update(id, { status: 'FAILED', lastError: 'Too old: platforms refuse events older than 7 days.' });
            return;
        }

        const attempts = event.attempts + 1;
        let result;
        try {
            result = await PLATFORM_SENDERS[pixel.platform](event.payload, this.pixelSettings.credentialsOf(pixel));
        } catch (error) {
            result = { ok: false, retry: false, message: `Cannot send: ${String(error)}`, response: null };
        }
        const now = new Date();

        if (result.ok) {
            await this.events.update(id, { status: 'SENT', attempts, sentAt: now, lastError: null, response: result.response });
            await this.pixels.update(pixel.id, { lastSentAt: now });
            return;
        }

        const giveUp = !result.retry || attempts >= MAX_ATTEMPTS;
        await this.events.update(id, {
            status: giveUp ? 'FAILED' : 'PENDING',
            attempts,
            lastError: result.message,
            response: result.response,
            nextAttemptAt: new Date(now.getTime() + (RETRY_DELAYS_MIN[attempts - 1] ?? 180) * 60_000),
        });
        await this.pixels.update(pixel.id, { lastError: result.message, lastErrorAt: now });
        if (giveUp) this.logger.warn(`${pixel.platform} ${event.eventName} ${event.eventId} failed: ${result.message}`);
    }

    /** The log keeps 30 days of delivered events and 90 days of failures. */
    private async purge(): Promise<void> {
        this.lastPurge = Date.now();
        const day = 24 * 60 * 60 * 1000;
        await this.events.delete({ status: In(['SENT', 'SKIPPED']), createdAt: LessThan(new Date(Date.now() - 30 * day)) });
        await this.events.delete({ status: 'FAILED', createdAt: LessThan(new Date(Date.now() - 90 * day)) });
    }
}
