import type { CarrierAccountSettings } from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * The store's account at one carrier. Single-store app: at most one account
 * per carrier code.
 */
@Entity('shipping_carrier_accounts')
@Index('UQ_shipping_carrier_accounts_code', ['carrierCode'], { unique: true })
@Index('UQ_shipping_carrier_accounts_webhook', ['webhookToken'], { unique: true })
export class CarrierAccount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Code from the carrier catalog, e.g. `yalidine`. */
  @Column({ type: 'varchar', length: 50 })
  carrierCode: string;

  @Column({ type: 'boolean', default: false })
  enabled: boolean;

  /** Optional label shown to customers instead of the catalog name. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  displayName: string | null;

  /** AES-256-GCM payload from `CredentialsCipher`; never sent to clients. */
  @Column({ type: 'text', nullable: true })
  credentialsEncrypted: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  settings: CarrierAccountSettings;

  /** Random secret embedded in the webhook URL given to the carrier. */
  @Column({ type: 'varchar', length: 64 })
  webhookToken: string;

  @Column({ type: 'integer', default: 0 })
  sortOrder: number;

  @Column({ type: 'timestamptz', nullable: true })
  lastVerifiedAt: Date | null;

  /** Last successful location sync. */
  @Column({ type: 'timestamptz', nullable: true })
  lastSyncedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
