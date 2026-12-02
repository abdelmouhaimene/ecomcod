import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AdminTrackingEvent, AdminTrackingEventList, TrackingEventStatus } from '@repo/types';
import { In, MoreThan, type Repository } from 'typeorm';
import type { TrackingEventQueryDto } from './dto/tracking.dto.js';
import { TrackingEvent } from './entities/tracking-event.entity.js';

export function toAdminEvent(event: TrackingEvent): AdminTrackingEvent<Date> {
    return {
        id: event.id,
        pixelId: event.pixelId,
        pixelName: event.pixel?.name ?? '',
        platform: event.platform,
        eventName: event.eventName,
        eventId: event.eventId,
        origin: event.origin,
        orderId: event.orderId,
        orderNumber: event.orderNumber,
        status: event.status,
        attempts: event.attempts,
        value: event.payload?.value ?? null,
        lastError: event.lastError,
        response: event.response,
        createdAt: event.createdAt,
        sentAt: event.sentAt,
    };
}

/** Delivery log shown in the dashboard. Customer data in payloads is never returned. */
@Injectable()
export class TrackingEventsService {
    constructor(@InjectRepository(TrackingEvent) private readonly events: Repository<TrackingEvent>) { }

    async list(query: TrackingEventQueryDto): Promise<AdminTrackingEventList<Date>> {
        const page = query.page ?? 1;
        const limit = query.limit ?? 25;
        const where = {
            ...(query.pixelId ? { pixelId: query.pixelId } : {}),
            ...(query.status ? { status: query.status } : {}),
            ...(query.eventName ? { eventName: query.eventName } : {}),
        };
        const [rows, total] = await this.events.findAndCount({
            where,
            relations: { pixel: true },
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });

        const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const countRows = await this.events
            .createQueryBuilder('e')
            .select('e.status', 'status')
            .addSelect('COUNT(*)', 'count')
            .where('e.createdAt > :since', { since })
            .andWhere(query.pixelId ? 'e.pixelId = :pixelId' : '1=1', { pixelId: query.pixelId })
            .groupBy('e.status')
            .getRawMany<{ status: TrackingEventStatus; count: string }>();
        const counts: Partial<Record<TrackingEventStatus, number>> = {};
        for (const row of countRows) counts[row.status] = Number(row.count);

        return { items: rows.map(toAdminEvent), total, page, limit, counts };
    }

    /** Failed or skipped events go back to the queue. */
    async retry(ids: string[]): Promise<number> {
        if (ids.length === 0) return 0;
        const result = await this.events.update(
            { id: In(ids), status: In(['FAILED', 'SKIPPED']) },
            { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null },
        );
        return result.affected ?? 0;
    }

    /** Every failure of the last 6 days (older ones would be refused anyway). */
    async retryAllFailed(pixelId?: string): Promise<number> {
        const since = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
        const result = await this.events.update(
            { status: 'FAILED', createdAt: MoreThan(since), ...(pixelId ? { pixelId } : {}) },
            { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null },
        );
        return result.affected ?? 0;
    }
}
