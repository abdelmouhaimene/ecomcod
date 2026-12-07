import {
    Check,
    Column,
    CreateDateColumn,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import type { AdSpendSource } from '@repo/types';
import { numericTransformer } from '../../common/transformers.js';
import type { AdCampaign } from './ad-campaign.entity.js';

/** What one campaign spent on one day, in its account's currency. */
@Entity('ad_spend')
@Index('UQ_ad_spend_campaign_date', ['campaignId', 'date'], { unique: true })
@Index('IDX_ad_spend_date', ['date'])
@Check('CHK_ad_spend_amount', '"amount" >= 0')
export class AdSpend {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'uuid' })
    campaignId: string;

    @ManyToOne('AdCampaign', { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'campaignId', foreignKeyConstraintName: 'FK_ad_spend_campaign' })
    campaign: AdCampaign;

    /** `YYYY-MM-DD`, the ad platform's day. */
    @Column({ type: 'date' })
    date: string;

    @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
    amount: number;

    @Column({ type: 'int', nullable: true })
    impressions: number | null;

    @Column({ type: 'int', nullable: true })
    clicks: number | null;

    /** Purchases the platform claims, to compare with real orders. */
    @Column({ type: 'int', nullable: true })
    reportedPurchases: number | null;

    @Column({ type: 'varchar', length: 10 })
    source: AdSpendSource;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}
