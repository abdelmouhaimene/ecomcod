import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { OrderActorType, OrderEventType, OrderStatus } from '@repo/types';
import type { Order } from './order.entity.js';

/**
 * Append-only history of an order: status changes, calls, notes, edits,
 * carrier and payment updates, stock moves. Never updated or deleted.
 */
@Entity('order_events')
@Index('IDX_order_events_order_time', ['orderId', 'createdAt'])
export class OrderEvent {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'uuid' })
    orderId: string;

    @ManyToOne('Order', { onDelete: 'CASCADE' })
    order: Order;

    @Column({ type: 'varchar', length: 20 })
    type: OrderEventType;

    @Column({ type: 'varchar', length: 20, nullable: true })
    fromStatus: OrderStatus | null;

    @Column({ type: 'varchar', length: 20, nullable: true })
    toStatus: OrderStatus | null;

    @Column({ type: 'text', nullable: true })
    message: string | null;

    @Column({ type: 'varchar', length: 20 })
    actorType: OrderActorType;

    /** Admin id or user id; null for carrier/system events. */
    @Column({ type: 'uuid', nullable: true })
    actorId: string | null;

    /** Name at the time of the event (admins can be renamed or removed). */
    @Column({ type: 'varchar', length: 150, nullable: true })
    actorName: string | null;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;
}
