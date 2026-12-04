import type { ShipmentStatusEvent } from '@repo/types';
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A status change the API has not accepted yet (API down, restarting...).
 * One row per shipment: each event carries the full current status, so only
 * the latest one needs to reach the API.
 */
@Entity('shipping_pending_api_events')
@Index('IDX_shipping_pending_api_events_due', ['nextAttemptAt'])
export class PendingApiEvent {
  @PrimaryColumn('uuid')
  shipmentId: string;

  @Column({ type: 'jsonb' })
  payload: ShipmentStatusEvent;

  @Column({ type: 'integer', default: 0 })
  attempts: number;

  @Column({ type: 'timestamptz' })
  nextAttemptAt: Date;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
