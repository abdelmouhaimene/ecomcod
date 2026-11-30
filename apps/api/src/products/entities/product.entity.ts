import {
    Check,
    Column,
    CreateDateColumn,
    Entity,
    Index,
    ManyToMany,
    OneToMany,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import { numericTransformer } from '../../common/transformers.js';
import type { Family } from '../../families/entities/family.entity.js';
import type { ProductCategory } from './product-category.entity.js';
import type { ProductImage } from './product-image.entity.js';
import type { ProductSku } from './product-sku.entity.js';
import type { ProductVariant } from './product-variant.entity.js';

@Entity('products')
@Index('UQ_products_ref', ['ref'], { unique: true })
@Check('CHK_products_price', '"price" >= 0')
@Check('CHK_products_old_price', '"oldPrice" IS NULL OR "oldPrice" >= 0')
@Check(
    'CHK_products_reviews',
    '"fakeReviews" >= 0 AND "fakeReviews" <= 5 AND "realReviews" >= 0 AND "realReviews" <= 5',
)
@Check('CHK_products_counters', '"fakeSolds" >= 0 AND "realSolds" >= 0')
@Check('CHK_products_stock', '"quantity" >= 0 AND "PMP" >= 0')
@Check(
    'CHK_products_dimensions',
    '("weight" IS NULL OR "weight" > 0) AND ("length" IS NULL OR "length" > 0) AND ' +
        '("width" IS NULL OR "width" > 0) AND ("height" IS NULL OR "height" > 0)',
)
export class Product {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'varchar', length: 50 })
    ref: string;

    @Column({ type: 'varchar', length: 150 })
    name: string;

    @Column({ type: 'varchar', length: 200, nullable: true })
    subtitle: string | null;

    @Column({ type: 'text', nullable: true })
    description: string | null;

    @Column({
        type: 'numeric',
        precision: 12,
        scale: 2,
        transformer: numericTransformer,
    })
    price: number;

    @Column({
        type: 'numeric',
        precision: 12,
        scale: 2,
        nullable: true,
        transformer: numericTransformer,
    })
    oldPrice: number | null;

    /** Shipping weight of one unit, in kilograms. */
    @Column({ type: 'numeric', precision: 8, scale: 3, nullable: true, transformer: numericTransformer })
    weight: number | null;

    /** Packed size of one unit, in centimeters (volumetric weight). */
    @Column({ type: 'numeric', precision: 7, scale: 1, nullable: true, transformer: numericTransformer })
    length: number | null;

    @Column({ type: 'numeric', precision: 7, scale: 1, nullable: true, transformer: numericTransformer })
    width: number | null;

    @Column({ type: 'numeric', precision: 7, scale: 1, nullable: true, transformer: numericTransformer })
    height: number | null;

    @Column({
        type: 'numeric',
        precision: 2,
        scale: 1,
        default: 0,
        transformer: numericTransformer,
    })
    fakeReviews: number;

    @Column({
        type: 'numeric',
        precision: 2,
        scale: 1,
        default: 0,
        transformer: numericTransformer,
    })
    realReviews: number;

    @Column({ type: 'int', default: 0 })
    fakeSolds: number;

    @Column({ type: 'int', default: 0 })
    realSolds: number;

    /** Stock on hand; only updated by stock entries. */
    @Column({ type: 'int', default: 0 })
    quantity: number;

    /** Weighted average purchase price (PMP/WAP); only updated by stock entries. */
    @Column({
        type: 'numeric',
        precision: 12,
        scale: 2,
        default: 0,
        transformer: numericTransformer,
    })
    PMP: number;

    /** String targets avoid an ESM cycle between catalog entities. */
    @OneToMany('ProductCategory', 'product')
    productCategories: ProductCategory[];

    /** Separate many-to-many grouping; categories above stay unchanged. */
    @ManyToMany('Family', 'products')
    families: Family[];

    @OneToMany('ProductImage', 'product')
    images: ProductImage[];

    @OneToMany('ProductVariant', 'product')
    variants: ProductVariant[];

    @OneToMany('ProductSku', 'product')
    skus: ProductSku[];

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}
