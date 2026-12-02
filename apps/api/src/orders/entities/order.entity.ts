import {
    Check,
    Column,
    CreateDateColumn,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    OneToMany,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import { numericTransformer } from '../../common/transformers.js';
import type { OrderPaymentStatus, ShipmentStatus, TrackingAttribution } from '@repo/types';
import type { User } from '../../users/entities/user.entity.js';
import type { OrderItem } from './order-item.entity.js';

export const ORDER_SOURCES = ['WEB', 'POS'] as const;
export type OrderSourceEntity = (typeof ORDER_SOURCES)[number];

export const ORDER_DELIVERY_TYPES = ['HOME', 'STOP_DESK'] as const;
export type OrderDeliveryTypeEntity = (typeof ORDER_DELIVERY_TYPES)[number];

export const ORDER_STATUSES = [
    'NEW',
    'NO_ANSWER',
    'POSTPONED',
    'CONFIRMED',
    'SHIPPED',
    'DELIVERED',
    'RETURNED',
    'CANCELLED',
    'COMPLETED',
] as const;
export type OrderStatusEntity = (typeof ORDER_STATUSES)[number];

/** Where the order's units are: still in stock, out (sold), or put back. */
export const ORDER_STOCK_STATES = ['NONE', 'DEDUCTED', 'RESTORED'] as const;
export type OrderStockState = (typeof ORDER_STOCK_STATES)[number];

@Entity('orders')
@Index('UQ_orders_number', ['orderNumber'], { unique: true })
@Index('IDX_orders_created', ['createdAt'])
@Index('IDX_orders_user', ['userId'])
@Index('IDX_orders_status', ['status'])
@Index('IDX_orders_shipment', ['shipmentId'])
@Check('CHK_orders_totals', '"subtotal" >= 0 AND "discount" >= 0 AND "shippingCost" >= 0 AND "taxAmount" >= 0 AND "total" >= 0')
export class Order {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'varchar', length: 40 })
    orderNumber: string;

    @Column({ type: 'varchar', length: 20 })
    source: OrderSourceEntity;

    @Column({ type: 'varchar', length: 20, default: 'NEW' })
    status: OrderStatusEntity;

    /** Customer account that placed the order; null for guests and POS. */
    @Column({ type: 'uuid', nullable: true })
    userId: string | null;

    @Column({ type: 'varchar', length: 20, default: 'UNPAID' })
    paymentStatus: OrderPaymentStatus;

    /** Guards stock moves so they happen exactly once per order. */
    @Column({ type: 'varchar', length: 20, default: 'NONE' })
    stockState: OrderStockState;

    @Column({ type: 'int', default: 0 })
    callAttempts: number;

    @Column({ type: 'timestamptz', nullable: true })
    postponedUntil: Date | null;

    @Column({ type: 'text', nullable: true })
    cancelReason: string | null;

    /** Shipment in the shipping service, once sent to the carrier. */
    @Column({ type: 'uuid', nullable: true })
    shipmentId: string | null;

    @Column({ type: 'varchar', length: 100, nullable: true })
    trackingNumber: string | null;

    @Column({ type: 'varchar', length: 30, nullable: true })
    shipmentStatus: ShipmentStatus | null;

    @Column({ type: 'varchar', length: 200, nullable: true })
    shipmentRawStatus: string | null;

    @Column({ type: 'text', nullable: true })
    shipmentMessage: string | null;

    /** Last failure when sending the parcel; cleared on success. */
    @Column({ type: 'text', nullable: true })
    shippingError: string | null;

    @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: numericTransformer })
    carrierFee: number | null;

    @Column({ type: 'timestamptz', nullable: true })
    confirmedAt: Date | null;

    @Column({ type: 'uuid', nullable: true })
    confirmedById: string | null;

    @Column({ type: 'timestamptz', nullable: true })
    shippedAt: Date | null;

    @Column({ type: 'timestamptz', nullable: true })
    deliveredAt: Date | null;

    @Column({ type: 'timestamptz', nullable: true })
    returnedAt: Date | null;

    @Column({ type: 'timestamptz', nullable: true })
    cancelledAt: Date | null;

    @Column({ type: 'varchar', length: 150, nullable: true })
    customerName: string | null;

    @Column({ type: 'varchar', length: 100, nullable: true })
    customerFirstName: string | null;

    @Column({ type: 'varchar', length: 100, nullable: true })
    customerLastName: string | null;

    @Column({ type: 'varchar', length: 200, nullable: true })
    customerEmail: string | null;

    @Column({ type: 'varchar', length: 20, nullable: true })
    customerPhone: string | null;

    @Column({ type: 'varchar', length: 2, nullable: true })
    wilayaCode: string | null;

    @Column({ type: 'varchar', length: 150, nullable: true })
    wilayaName: string | null;

    @Column({ type: 'varchar', length: 4, nullable: true })
    communeCode: string | null;

    @Column({ type: 'varchar', length: 150, nullable: true })
    communeName: string | null;

    @Column({ type: 'text', nullable: true })
    notes: string | null;

    @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
    subtotal: number;

    @Column({
        type: 'numeric',
        precision: 12,
        scale: 2,
        default: 0,
        transformer: numericTransformer,
    })
    discount: number;

    @Column({
        type: 'numeric',
        precision: 12,
        scale: 2,
        default: 0,
        transformer: numericTransformer,
    })
    shippingCost: number;

    @Column({
        type: 'numeric',
        precision: 12,
        scale: 2,
        default: 0,
        transformer: numericTransformer,
    })
    taxAmount: number;

    @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
    total: number;

    @Column({ type: 'boolean', default: false })
    freeShipping: boolean;

    /** Carrier chosen at checkout (shipping service code, e.g. `yalidine`). */
    @Column({ type: 'varchar', length: 50, nullable: true })
    shippingCarrierCode: string | null;

    /** Carrier name as shown to the customer when ordering. */
    @Column({ type: 'varchar', length: 100, nullable: true })
    shippingCarrierName: string | null;

    @Column({ type: 'varchar', length: 20, nullable: true })
    deliveryType: OrderDeliveryTypeEntity | null;

    /** Carrier agency id for stop-desk deliveries. */
    @Column({ type: 'varchar', length: 100, nullable: true })
    stopDeskId: string | null;

    @Column({ type: 'varchar', length: 200, nullable: true })
    stopDeskName: string | null;

    /**
     * Ad click ids, pixel cookies, IP and user agent captured at checkout, so
     * conversions sent later (confirmation, delivery) still match the ad click.
     */
    @Column({ type: 'jsonb', nullable: true })
    attribution: (TrackingAttribution & { ip?: string | null; userAgent?: string | null }) | null;

    @ManyToOne('User', { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_orders_user' })
    user: User | null;

    @OneToMany('OrderItem', 'order', { cascade: true })
    items: OrderItem[];

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}
