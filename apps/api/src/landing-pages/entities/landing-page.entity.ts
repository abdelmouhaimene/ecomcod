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
import type { LandingTargetType } from '@repo/types';
import type { Offer } from '../../offers/entities/offer.entity.js';
import type { Product } from '../../products/entities/product.entity.js';

/**
 * A marketing page at `storeURL/<slug>`: images, then a product or offer.
 * Deleting the product or offer keeps the page and its images (the target id
 * becomes null); it is then not served until an admin picks a new target.
 */
@Entity('landing_pages')
@Index('UQ_landing_pages_slug', ['slug'], { unique: true })
@Index('IDX_landing_pages_product', ['productId'])
@Index('IDX_landing_pages_offer', ['offerId'])
@Check('CHK_landing_pages_target', `"targetType" IN ('PRODUCT', 'OFFER')`)
export class LandingPage {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'varchar', length: 80 })
    slug: string;

    @Column({ type: 'varchar', length: 150 })
    title: string;

    @Column({ type: 'varchar', length: 10 })
    targetType: LandingTargetType;

    @Column({ type: 'uuid', nullable: true })
    productId: string | null;

    @ManyToOne('Product', { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'productId', foreignKeyConstraintName: 'FK_landing_pages_product' })
    product: Product | null;

    @Column({ type: 'uuid', nullable: true })
    offerId: string | null;

    @ManyToOne('Offer', { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'offerId', foreignKeyConstraintName: 'FK_landing_pages_offer' })
    offer: Offer | null;

    /** Image URLs in display order. */
    @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
    images: string[];

    @Column({ type: 'boolean', default: true })
    isActive: boolean;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}
