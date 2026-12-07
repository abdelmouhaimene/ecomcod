import {
    Column,
    CreateDateColumn,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import type { Product } from '../../products/entities/product.entity.js';
import type { AdAccount } from './ad-account.entity.js';

/** A campaign of an ad account; linking it to a product puts its spend on that product. */
@Entity('ad_campaigns')
@Index('IDX_ad_campaigns_account', ['accountId'])
@Index('IDX_ad_campaigns_product', ['productId'])
@Index('UQ_ad_campaigns_account_external', ['accountId', 'externalId'], {
    unique: true,
    where: '"externalId" IS NOT NULL',
})
export class AdCampaign {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'uuid' })
    accountId: string;

    @ManyToOne('AdAccount', { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'accountId', foreignKeyConstraintName: 'FK_ad_campaigns_account' })
    account: AdAccount;

    @Column({ type: 'varchar', length: 200 })
    name: string;

    /** The platform's campaign id, when known (imports and API sync match on it). */
    @Column({ type: 'varchar', length: 100, nullable: true })
    externalId: string | null;

    @Column({ type: 'uuid', nullable: true })
    productId: string | null;

    @ManyToOne('Product', { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'productId', foreignKeyConstraintName: 'FK_ad_campaigns_product' })
    product: Product | null;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}
