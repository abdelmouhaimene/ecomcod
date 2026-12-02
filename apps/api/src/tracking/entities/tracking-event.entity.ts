import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { TrackingEventName, TrackingEventOrigin, TrackingEventStatus, TrackingPlatform } from '@repo/types';
import type { ConversionEvent } from '../conversion-event.js';
import { TrackingPixel } from './tracking-pixel.entity.js';

/**
 * Outbox of server-side events, one row per pixel. Rows are written in the
 * same transaction as the order change that caused them, then delivered by
 * the dispatcher with retries. The unique key makes enqueueing idempotent.
 */
@Entity('tracking_events')
@Index('UQ_tracking_events_pixel_event', ['pixelId', 'eventName', 'eventId'], { unique: true })
@Index('IDX_tracking_events_due', ['status', 'nextAttemptAt'])
@Index('IDX_tracking_events_created', ['createdAt'])
export class TrackingEvent {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'uuid' })
    pixelId: string;

    @ManyToOne(() => TrackingPixel, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'pixelId', foreignKeyConstraintName: 'FK_tracking_events_pixel' })
    pixel: TrackingPixel;

    @Column({ type: 'varchar', length: 20 })
    platform: TrackingPlatform;

    @Column({ type: 'varchar', length: 40 })
    eventName: TrackingEventName;

    @Column({ type: 'varchar', length: 100 })
    eventId: string;

    @Column({ type: 'varchar', length: 20 })
    origin: TrackingEventOrigin;

    @Column({ type: 'uuid', nullable: true })
    orderId: string | null;

    @Column({ type: 'varchar', length: 40, nullable: true })
    orderNumber: string | null;

    /** Platform-neutral event, including the unhashed customer data (hashed at send time). */
    @Column({ type: 'jsonb' })
    payload: ConversionEvent;

    @Column({ type: 'varchar', length: 20, default: 'PENDING' })
    status: TrackingEventStatus;

    @Column({ type: 'int', default: 0 })
    attempts: number;

    @Column({ type: 'timestamptz', default: () => 'now()' })
    nextAttemptAt: Date;

    @Column({ type: 'text', nullable: true })
    lastError: string | null;

    @Column({ type: 'text', nullable: true })
    response: string | null;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @Column({ type: 'timestamptz', nullable: true })
    sentAt: Date | null;
}
