import type { CarrierLocationKind, LocationMatchStatus } from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * A wilaya, commune or stop-desk as one carrier knows it, linked to the
 * store's own codes. This is the translation table every adapter call uses.
 */
@Entity('shipping_carrier_locations')
@Index('UQ_shipping_locations_external', ['carrierCode', 'kind', 'externalId'], { unique: true })
@Index('IDX_shipping_locations_commune', ['carrierCode', 'kind', 'communeCode'])
@Index('IDX_shipping_locations_wilaya', ['carrierCode', 'kind', 'wilayaCode'])
export class CarrierLocation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50 })
  carrierCode: string;

  @Column({ type: 'varchar', length: 20 })
  kind: CarrierLocationKind;

  @Column({ type: 'varchar', length: 100 })
  externalId: string;

  /** Carrier id of the parent: wilaya for a commune, commune (or wilaya) for a stop-desk. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  externalParentId: string | null;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  nameAr: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  address: string | null;

  /**
   * Store wilaya code. For WILAYA rows this is the 58-wilaya code the carrier
   * uses; for communes and stop-desks it is the commune's current wilaya.
   */
  @Column({ type: 'varchar', length: 2, nullable: true })
  wilayaCode: string | null;

  /** Store commune code; null while unmatched. */
  @Column({ type: 'varchar', length: 4, nullable: true })
  communeCode: string | null;

  @Column({ type: 'varchar', length: 20, default: 'UNMATCHED' })
  matchStatus: LocationMatchStatus;

  /** Possible store commune codes when the automatic match was ambiguous. */
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  candidates: string[];

  @Column({ type: 'boolean', default: true })
  homeAvailable: boolean;

  @Column({ type: 'boolean', default: true })
  stopDeskAvailable: boolean;

  /** False when the carrier stopped returning it in the last sync. */
  @Column({ type: 'boolean', default: true })
  active: boolean;

  @Column({ type: 'jsonb', nullable: true })
  raw: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
