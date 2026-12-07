import { Check, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { AdCurrency, AdPlatform } from '@repo/types';
import { numericTransformer } from '../../common/transformers.js';

/** One ad account (Meta, TikTok, Google…) and the currency it bills in. */
@Entity('ad_accounts')
@Check('CHK_ad_accounts_rate', '"defaultRate" IS NULL OR "defaultRate" > 0')
export class AdAccount {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'varchar', length: 20 })
    platform: AdPlatform;

    @Column({ type: 'varchar', length: 100 })
    name: string;

    @Column({ type: 'varchar', length: 100, nullable: true })
    externalId: string | null;

    @Column({ type: 'varchar', length: 3 })
    currency: AdCurrency;

    /** DZD per unit of `currency` while no top-up is recorded. */
    @Column({ type: 'numeric', precision: 12, scale: 4, nullable: true, transformer: numericTransformer })
    defaultRate: number | null;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}
