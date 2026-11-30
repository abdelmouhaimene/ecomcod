import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export const WEBHOOK_DELIVERY_RESULTS = ['PROCESSED', 'REJECTED', 'FAILED'] as const;
export type WebhookDeliveryResult = (typeof WEBHOOK_DELIVERY_RESULTS)[number];

/**
 * Raw log of every webhook call. Carrier payloads change without notice, so
 * keeping them lets us replay or debug a mapping after the fact.
 */
@Entity('shipping_webhook_deliveries')
@Index('IDX_shipping_webhooks_carrier_time', ['carrierCode', 'receivedAt'])
export class WebhookDelivery {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50 })
  carrierCode: string;

  @Column({ type: 'varchar', length: 10 })
  method: string;

  /** Selected headers only (content-type, user-agent, signatures). */
  @Column({ type: 'jsonb', nullable: true })
  headers: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  query: unknown;

  @Column({ type: 'jsonb', nullable: true })
  body: unknown;

  @Column({ type: 'varchar', length: 20 })
  result: WebhookDeliveryResult;

  @Column({ type: 'integer', default: 0 })
  updatesApplied: number;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  receivedAt: Date;
}
