import type { ShipmentStatus } from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Shipment } from './shipment.entity.js';

export const SHIPMENT_EVENT_SOURCES = ['CREATE', 'WEBHOOK', 'POLL', 'MANUAL'] as const;
export type ShipmentEventSource = (typeof SHIPMENT_EVENT_SOURCES)[number];

/** Status history; `dedupeKey` makes webhook retries and re-polls idempotent. */
@Entity('shipping_shipment_events')
@Index('UQ_shipping_events_dedupe', ['shipmentId', 'dedupeKey'], { unique: true })
@Index('IDX_shipping_events_shipment_time', ['shipmentId', 'occurredAt'])
export class ShipmentEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  shipmentId: string;

  @ManyToOne('Shipment', 'events', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'shipmentId' })
  shipment: Shipment;

  @Column({ type: 'varchar', length: 30 })
  status: ShipmentStatus;

  @Column({ type: 'varchar', length: 200 })
  rawStatus: string;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  location: string | null;

  @Column({ type: 'timestamptz' })
  occurredAt: Date;

  @Column({ type: 'varchar', length: 20 })
  source: ShipmentEventSource;

  @Column({ type: 'varchar', length: 200 })
  dedupeKey: string;

  @Column({ type: 'jsonb', nullable: true })
  raw: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
