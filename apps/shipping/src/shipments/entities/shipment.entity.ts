import type {
  DeliveryType,
  ShipmentPaymentStatus,
  ShipmentRecipient,
  ShipmentStatus,
} from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { numericTransformer } from '../../common/transformers.js';
import type { ShipmentEvent } from './shipment-event.entity.js';

/** One parcel registered (or about to be) at a carrier for an API order. */
@Entity('shipping_shipments')
@Index('IDX_shipping_shipments_order', ['orderId'])
@Index('UQ_shipping_shipments_tracking', ['carrierCode', 'trackingNumber'], {
  unique: true,
  where: '"trackingNumber" IS NOT NULL',
})
@Index('IDX_shipping_shipments_status', ['status'])
export class Shipment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Order id in the API database (no FK: separate service). */
  @Column({ type: 'uuid' })
  orderId: string;

  @Column({ type: 'varchar', length: 40 })
  orderNumber: string;

  @Column({ type: 'varchar', length: 50 })
  carrierCode: string;

  @Column({ type: 'varchar', length: 20 })
  deliveryType: DeliveryType;

  @Column({ type: 'varchar', length: 2 })
  wilayaCode: string;

  @Column({ type: 'varchar', length: 4 })
  communeCode: string;

  /** Carrier stop-desk id, for STOP_DESK deliveries. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  stopDeskId: string | null;

  @Column({ type: 'jsonb' })
  recipient: ShipmentRecipient;

  @Column({ type: 'varchar', length: 100, nullable: true })
  trackingNumber: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  externalId: string | null;

  @Column({ type: 'varchar', length: 30, default: 'PENDING' })
  status: ShipmentStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  rawStatus: string | null;

  @Column({ type: 'varchar', length: 20, default: 'UNPAID' })
  paymentStatus: ShipmentPaymentStatus;

  @Column({ type: 'varchar', length: 100, nullable: true })
  rawPaymentStatus: string | null;

  /** Message of the latest carrier event (e.g. a failed-delivery reason). */
  @Column({ type: 'text', nullable: true })
  lastMessage: string | null;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
  codAmount: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  quotedFee: number | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  labelUrl: string | null;

  /** Exact payload sent to the carrier, for support/debugging. */
  @Column({ type: 'jsonb', nullable: true })
  requestPayload: unknown;

  @Column({ type: 'jsonb', nullable: true })
  carrierResponse: unknown;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastStatusAt: Date | null;

  @OneToMany('ShipmentEvent', 'shipment')
  events: ShipmentEvent[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
