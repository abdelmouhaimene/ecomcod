import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { ShipmentStatusEvent } from '@repo/types';
import { LessThanOrEqual, Repository } from 'typeorm';
import { INTERNAL_API_KEY_HEADER } from '../common/guards/internal-api-key.guard.js';
import { PendingApiEvent } from './entities/pending-api-event.entity.js';

/** How often waiting events are retried. */
const RETRY_INTERVAL_MS = 60_000;
/** Waiting events sent per round. */
const RETRY_BATCH = 50;
/** After this many tries (about 3 days) the event is dropped and logged. */
export const MAX_ATTEMPTS = 80;
/** Delay before the next try: 1, 2, 4... minutes, at most 1 hour. */
export const retryDelayMs = (attempts: number): number => Math.min(60, 2 ** Math.max(0, attempts - 1)) * 60_000;

/**
 * Tells the API when a shipment changes status, so the order follows.
 *
 * Each event is saved first, then sent; it is removed once the API accepts
 * it. When the API is down or refuses it, it is retried with a growing
 * delay until it goes through, so an order never stays behind its parcel.
 * Disabled when `API_EVENTS_URL` is empty.
 */
@Injectable()
export class ShipmentEventsNotifier implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(ShipmentEventsNotifier.name);
  private readonly url: string;
  private readonly apiKey: string;
  private timer: NodeJS.Timeout | null = null;
  private retrying = false;

  constructor(
    config: ConfigService,
    @InjectRepository(PendingApiEvent)
    private readonly pending: Repository<PendingApiEvent>,
  ) {
    this.url = config.get<string>('API_EVENTS_URL')?.trim() ?? '';
    this.apiKey = config.get<string>('INTERNAL_API_KEY') ?? '';
  }

  get enabled(): boolean {
    return this.url.length > 0;
  }

  onModuleInit(): void {
    if (!this.enabled) return;
    this.timer = setInterval(() => void this.retryDue(), RETRY_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  publish(event: ShipmentStatusEvent): void {
    if (!this.enabled) return;
    void this.deliver(event).catch((error: unknown) =>
      this.logger.error(`Could not queue the event of ${event.shipmentId}: ${String(error)}`),
    );
  }

  /** Saves the event (replacing an older one of the same shipment), then sends it. */
  async deliver(event: ShipmentStatusEvent): Promise<boolean> {
    await this.pending.upsert(
      { shipmentId: event.shipmentId, payload: event, attempts: 0, nextAttemptAt: new Date(), lastError: null },
      ['shipmentId'],
    );
    return this.attempt(event, 0);
  }

  /** One retry round over the events whose delay has passed. */
  async retryDue(): Promise<number> {
    if (this.retrying) return 0;
    this.retrying = true;
    try {
      const due = await this.pending.find({
        where: { nextAttemptAt: LessThanOrEqual(new Date()) },
        order: { nextAttemptAt: 'ASC' },
        take: RETRY_BATCH,
      });
      let delivered = 0;
      for (const row of due) {
        if (await this.attempt(row.payload, row.attempts)) delivered += 1;
      }
      if (delivered > 0) this.logger.log(`Delivered ${delivered} waiting shipment event(s) to the API`);
      return delivered;
    } finally {
      this.retrying = false;
    }
  }

  private async attempt(event: ShipmentStatusEvent, previousAttempts: number): Promise<boolean> {
    let failure: string;
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [INTERNAL_API_KEY_HEADER]: this.apiKey },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        // Only this version: a newer event saved meanwhile stays queued.
        await this.pending
          .createQueryBuilder()
          .delete()
          .where('"shipmentId" = :id', { id: event.shipmentId })
          .andWhere(`payload->>'occurredAt' = :at AND payload->>'status' = :status`, {
            at: event.occurredAt,
            status: event.status,
          })
          .execute();
        return true;
      }
      failure = `HTTP ${response.status}`;
    } catch (error) {
      failure = String(error);
    }

    const attempts = previousAttempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await this.pending.delete({ shipmentId: event.shipmentId });
      this.logger.error(
        `Gave up sending the ${event.status} event of ${event.shipmentId} (order ${event.orderNumber}) after ${attempts} tries: ${failure}`,
      );
      return false;
    }
    await this.pending.update(
      { shipmentId: event.shipmentId },
      { attempts, lastError: failure.slice(0, 500), nextAttemptAt: new Date(Date.now() + retryDelayMs(attempts)) },
    );
    this.logger.warn(`API did not take the event of ${event.shipmentId} (${failure}); try ${attempts}, will retry`);
    return false;
  }
}
