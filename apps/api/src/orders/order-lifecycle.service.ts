import { BadRequestException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    ORDER_PAYMENT_STATUSES,
    ORDER_PENDING_STATUSES,
    TERMINAL_SHIPMENT_STATUSES,
    type AdminOrder,
    type AdminOrderList,
    type CreateShipmentPayload,
    type OrderPaymentStatus,
    type OrderPhoneHistory,
    type OrderStockWarning,
    type OrderStatus,
    type PublicShipment,
    type ShipmentPaymentStatus,
    type ShipmentStatus,
    type ShipmentStatusEvent,
} from '@repo/types';
import { Brackets, DataSource, In, type EntityManager, type Repository } from 'typeorm';
import { ConversionsService } from '../tracking/conversions.service.js';
import { ParcelService } from '../shipping/parcel.service.js';
import { ShippingQuotesService } from '../shipping/shipping-quotes.service.js';
import { ShippingClient } from '../shipping/shipping.client.js';
import type { AdminOrderListQueryDto, OrderEditDto } from './dto/admin-order.dto.js';
import { OrderItem } from './entities/order-item.entity.js';
import { Order } from './entities/order.entity.js';
import { OrderEventsService } from './order-events.service.js';
import { toAdminOrder, type OrderActor } from './order-mapper.js';
import { OrderStockService, type StockTouch } from './order-stock.service.js';

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

const CARRIER_ACTOR: OrderActor = { type: 'CARRIER', id: null, name: null };

/** Carrier states that mean the parcel left the store. */
const IN_PROGRESS: readonly ShipmentStatus[] = [
    'PICKED_UP',
    'IN_TRANSIT',
    'OUT_FOR_DELIVERY',
    'AT_STOP_DESK',
    'DELIVERY_FAILED',
    'RETURNING',
];

/** Shipment state as the shipping service reports it. */
interface ShipmentState {
    shipmentId: string;
    trackingNumber: string | null;
    status: ShipmentStatus;
    rawStatus: string | null;
    paymentStatus: ShipmentPaymentStatus;
    deliveryFee: number | null;
    message: string | null;
}

/** `+213555...` / `00213555...` -> `0555...` (carriers want the local form). */
export function localPhone(phone: string | null): string | null {
    if (!phone) return null;
    const compact = phone.replace(/[\s().-]/g, '');
    if (/^0[567]\d{8}$/.test(compact)) return compact;
    const match = /^(?:\+|00)?213([567]\d{8})$/.exec(compact);
    return match ? `0${match[1]}` : null;
}

/** Order status implied by a carrier state, or null to keep the current one. */
export function statusFromShipment(current: OrderStatus, state: ShipmentState): OrderStatus | null {
    if (current !== 'CONFIRMED' && current !== 'SHIPPED') return null;
    if (state.status === 'DELIVERED' || state.paymentStatus !== 'UNPAID') return 'DELIVERED';
    if (state.status === 'RETURNED') return 'RETURNED';
    if (IN_PROGRESS.includes(state.status)) return current === 'SHIPPED' ? null : 'SHIPPED';
    return null;
}

/**
 * Everything that happens to a web order after checkout: the confirmation
 * call (agents), the parcel at the carrier, and carrier/payment updates.
 * Every change runs in a transaction on the locked order row and writes a
 * history line in the same transaction.
 */
@Injectable()
export class OrderLifecycleService {
    private readonly logger = new Logger(OrderLifecycleService.name);

    constructor(
        @InjectRepository(Order) private readonly orders: Repository<Order>,
        private readonly dataSource: DataSource,
        private readonly stock: OrderStockService,
        private readonly history: OrderEventsService,
        private readonly shipping: ShippingClient,
        private readonly quotes: ShippingQuotesService,
        private readonly parcels: ParcelService,
        private readonly conversions: ConversionsService,
    ) { }

    // ----------------------------------------------------------------- reading

    async list(query: AdminOrderListQueryDto): Promise<AdminOrderList<Date>> {
        const page = Math.max(1, query.page ?? 1);
        const limit = Math.min(100, Math.max(1, query.limit ?? 25));

        const filtered = () => {
            const qb = this.orders.createQueryBuilder('o');
            if (query.source) qb.andWhere('o.source = :source', { source: query.source });
            const search = query.search?.trim();
            if (search) {
                const like = `%${search.replace(/[%_\\]/g, (char) => `\\${char}`)}%`;
                qb.andWhere(
                    new Brackets((where) => {
                        where
                            .where('o.orderNumber ILIKE :like', { like })
                            .orWhere('o.customerPhone ILIKE :like', { like })
                            .orWhere('o.customerName ILIKE :like', { like })
                            .orWhere('o.trackingNumber ILIKE :like', { like });
                    }),
                );
            }
            return qb;
        };

        const countRows = await filtered()
            .select('o.status', 'status')
            .addSelect('COUNT(*)', 'count')
            .groupBy('o.status')
            .getRawMany<{ status: OrderStatus; count: string }>();
        const counts: Partial<Record<OrderStatus, number>> = {};
        for (const row of countRows) counts[row.status] = Number(row.count);

        const pageQuery = filtered().select('o.id', 'id');
        if (query.status) pageQuery.andWhere('o.status = :status', { status: query.status });
        // Postponed calls: the next one due first. Everything else: newest first.
        if (query.status === 'POSTPONED') {
            pageQuery.orderBy('o.postponedUntil', 'ASC', 'NULLS LAST').addOrderBy('o.createdAt', 'ASC');
        } else {
            pageQuery.orderBy('o.createdAt', 'DESC');
        }
        const total = await pageQuery.clone().getCount();
        const ids = (await pageQuery.offset((page - 1) * limit).limit(limit).getRawMany<{ id: string }>()).map(
            (row) => row.id,
        );
        const rows = ids.length
            ? await this.orders.find({ where: { id: In(ids) }, relations: { items: true } })
            : [];
        const byId = new Map(rows.map((order) => [order.id, order]));
        const ordered = ids.map((id) => byId.get(id)).filter((order): order is Order => !!order);
        const [histories, warnings] = await Promise.all([this.phoneHistories(ordered), this.stockWarnings(ordered)]);
        return {
            items: ordered.map((order) =>
                toAdminOrder(order, undefined, histories.get(order.id) ?? null, warnings.get(order.id) ?? null),
            ),
            total,
            page,
            limit,
            counts,
        };
    }

    async detail(id: string): Promise<AdminOrder<Date>> {
        const order = await this.orders.findOne({ where: { id }, relations: { items: true } });
        if (!order) throw new NotFoundException('Order not found');
        const [events, histories, warnings] = await Promise.all([
            this.history.list(id),
            this.phoneHistories([order]),
            this.stockWarnings([order]),
        ]);
        return toAdminOrder(order, events, histories.get(order.id) ?? null, warnings.get(order.id) ?? null);
    }

    /**
     * Stock is only taken when an order is confirmed, so a waiting order can
     * become impossible to ship. Compares each waiting order with the
     * current stock, and with what all waiting orders want together.
     */
    private async stockWarnings(orders: Order[]): Promise<Map<string, OrderStockWarning>> {
        const result = new Map<string, OrderStockWarning>();
        const waiting = orders.filter(
            (order) => order.source === 'WEB' && ORDER_PENDING_STATUSES.includes(order.status) && order.stockState === 'NONE',
        );
        const skuIds = [...new Set(waiting.flatMap((order) => (order.items ?? []).map((item) => item.skuId)))];
        if (skuIds.length === 0) return result;

        const [stockRows, demandRows] = await Promise.all([
            this.dataSource
                .createQueryBuilder()
                .select('sku.id', 'id')
                .addSelect('sku."stockQuantity"', 'stock')
                .from('product_skus', 'sku')
                .where('sku.id IN (:...skuIds)', { skuIds })
                .getRawMany<{ id: string; stock: number | string }>(),
            this.dataSource
                .createQueryBuilder()
                .select('item."skuId"', 'id')
                .addSelect('SUM(item.quantity)', 'demand')
                .from('order_items', 'item')
                .innerJoin('orders', 'o', 'o.id = item."orderId"')
                .where('item."skuId" IN (:...skuIds)', { skuIds })
                .andWhere("o.source = 'WEB'")
                .andWhere('o.status IN (:...pending)', { pending: [...ORDER_PENDING_STATUSES] })
                .andWhere(`o."stockState" = 'NONE'`)
                .groupBy('item."skuId"')
                .getRawMany<{ id: string; demand: number | string }>(),
        ]);
        const stock = new Map(stockRows.map((row) => [row.id, Number(row.stock)]));
        const demand = new Map(demandRows.map((row) => [row.id, Number(row.demand)]));

        for (const order of waiting) {
            const needed = new Map<string, number>();
            for (const item of order.items ?? []) needed.set(item.skuId, (needed.get(item.skuId) ?? 0) + item.quantity);
            let warning: OrderStockWarning | null = null;
            for (const [skuId, quantity] of needed) {
                const available = stock.get(skuId) ?? 0;
                if (available < quantity) {
                    warning = 'SHORT';
                    break;
                }
                if (available < (demand.get(skuId) ?? quantity)) warning = 'SHARED';
            }
            if (warning) result.set(order.id, warning);
        }
        return result;
    }

    /**
     * For each order, the other web orders sharing its phone number. Numbers
     * are compared on their last 9 digits so 0555..., +213555... and spaces
     * all match. One query for the whole page.
     */
    private async phoneHistories(orders: Order[]): Promise<Map<string, OrderPhoneHistory>> {
        const result = new Map<string, OrderPhoneHistory>();
        const keyOf = (phone: string | null | undefined) => {
            const digits = (phone ?? '').replace(/\D/g, '');
            return digits.length >= 9 ? digits.slice(-9) : null;
        };
        const keys = [...new Set(orders.map((order) => keyOf(order.customerPhone)).filter((key): key is string => !!key))];
        if (keys.length === 0) return result;

        const rows = await this.orders
            .createQueryBuilder('o')
            .select(`right(regexp_replace("o"."customerPhone", '[^0-9]', '', 'g'), 9)`, 'phone')
            .addSelect('o.status', 'status')
            .addSelect('COUNT(*)', 'count')
            .where("o.source = 'WEB'")
            .andWhere(`right(regexp_replace("o"."customerPhone", '[^0-9]', '', 'g'), 9) IN (:...keys)`, { keys })
            .groupBy('phone')
            .addGroupBy('o.status')
            .getRawMany<{ phone: string; status: OrderStatus; count: string }>();

        const bucket = (status: OrderStatus): keyof OrderPhoneHistory | null =>
            status === 'DELIVERED'
                ? 'delivered'
                : status === 'RETURNED'
                  ? 'returned'
                  : status === 'CANCELLED'
                    ? 'cancelled'
                    : status === 'COMPLETED'
                      ? null
                      : 'open';
        const totals = new Map<string, OrderPhoneHistory>();
        for (const row of rows) {
            const target = bucket(row.status);
            if (!target) continue;
            const entry = totals.get(row.phone) ?? { open: 0, delivered: 0, returned: 0, cancelled: 0 };
            entry[target] += Number(row.count);
            totals.set(row.phone, entry);
        }
        for (const order of orders) {
            const key = keyOf(order.customerPhone);
            if (!key) continue;
            const entry = { ...(totals.get(key) ?? { open: 0, delivered: 0, returned: 0, cancelled: 0 }) };
            // Leave the order itself out of its own history.
            const own = order.source === 'WEB' ? bucket(order.status) : null;
            if (own) entry[own] = Math.max(0, entry[own] - 1);
            result.set(order.id, entry);
        }
        return result;
    }

    // ------------------------------------------------------ confirmation call

    /** Confirms the order: stock leaves, then the parcel is sent to the carrier. */
    async confirm(id: string, actor: OrderActor): Promise<AdminOrder<Date>> {
        const order = await this.loadWithItems(id);
        this.assertWeb(order);
        if (!ORDER_PENDING_STATUSES.includes(order.status)) {
            throw new BadRequestException(`Only new orders can be confirmed (this one is ${order.status}).`);
        }
        this.assertShippable(order);

        const required = new Map<string, number>();
        for (const item of order.items) required.set(item.skuId, (required.get(item.skuId) ?? 0) + item.quantity);

        await this.stock.withSkuLocks([...required.keys()], () =>
            this.mutate(id, async (locked, manager) => {
                if (!ORDER_PENDING_STATUSES.includes(locked.status)) {
                    throw new BadRequestException(`Only new orders can be confirmed (this one is ${locked.status}).`);
                }
                const touch = await this.stock.deduct(manager, id, required);
                await this.setStatus(manager, locked, 'CONFIRMED', actor, null, {
                    stockState: 'DEDUCTED',
                    confirmedAt: new Date(),
                    confirmedById: actor.id,
                    postponedUntil: null,
                    shippingError: null,
                });
                const units = [...required.values()].reduce((sum, quantity) => sum + quantity, 0);
                await this.history.record(id, { type: 'STOCK', actor, message: `${units} unit(s) taken from stock` }, manager);
                return touch;
            }),
        );

        // The confirmation stands even if the carrier refuses; the agent retries.
        await this.sendToCarrier(id, actor, false);
        return this.detail(id);
    }

    async noAnswer(id: string, actor: OrderActor, note?: string | null): Promise<AdminOrder<Date>> {
        return this.mutate(id, async (order, manager) => {
            this.assertWeb(order);
            this.assertPending(order);
            const attempts = order.callAttempts + 1;
            await this.setStatus(manager, order, 'NO_ANSWER', actor, null, { callAttempts: attempts }, 'CALL');
            await this.history.record(
                id,
                { type: 'CALL', actor, message: [`No answer (attempt ${attempts})`, note].filter(Boolean).join(' - ') },
                manager,
            );
        });
    }

    async postpone(id: string, actor: OrderActor, until: Date, note?: string | null): Promise<AdminOrder<Date>> {
        if (Number.isNaN(until.getTime()) || until.getTime() < Date.now() - 60_000) {
            throw new BadRequestException('Choose a future date for the next call.');
        }
        return this.mutate(id, async (order, manager) => {
            this.assertWeb(order);
            this.assertPending(order);
            await this.setStatus(manager, order, 'POSTPONED', actor, null, { postponedUntil: until }, 'CALL');
            await this.history.record(
                id,
                { type: 'CALL', actor, message: [`Call back on ${algiersTime(until)}`, note].filter(Boolean).join(' - ') },
                manager,
            );
        });
    }

    /**
     * Before confirmation: just cancelled. After: the parcel is cancelled at
     * the carrier first (only possible before pickup), then stock comes back.
     */
    async cancel(id: string, actor: OrderActor, reason: string): Promise<AdminOrder<Date>> {
        const order = await this.loadWithItems(id);
        this.assertWeb(order);
        if (!ORDER_PENDING_STATUSES.includes(order.status) && order.status !== 'CONFIRMED') {
            throw new BadRequestException(
                order.status === 'SHIPPED'
                    ? 'The parcel is already with the carrier: wait for it and mark it returned.'
                    : `This order is ${order.status} and can no longer be cancelled.`,
            );
        }
        if (order.status === 'CONFIRMED' && order.shipmentId && order.shipmentStatus !== 'CANCELLED') {
            try {
                await this.shipping.post(`shipments/${order.shipmentId}/cancel`);
            } catch (error) {
                throw new BadRequestException(
                    `The carrier refused to cancel the parcel (${messageOf(error)}). If it was already picked up, wait for it and mark it returned.`,
                );
            }
        } else if (order.status === 'CONFIRMED' && !order.shipmentId) {
            // A failed send can leave a shipment saved but never accepted by the carrier.
            await this.cancelUnsentShipments(order.id);
        }
        return this.mutate(id, async (locked, manager) => {
            let touch: StockTouch | undefined;
            if (locked.stockState === 'DEDUCTED') touch = await this.restoreStock(manager, locked, actor);
            await this.setStatus(manager, locked, 'CANCELLED', actor, reason, {
                cancelledAt: new Date(),
                cancelReason: reason,
                shippingError: null,
            });
            return touch;
        });
    }

    /** Parcel came back (or the customer returned it after delivery): stock comes back. */
    async markReturned(id: string, actor: OrderActor, note?: string | null): Promise<AdminOrder<Date>> {
        return this.mutate(id, async (order, manager) => {
            this.assertWeb(order);
            if (!['CONFIRMED', 'SHIPPED', 'DELIVERED'].includes(order.status)) {
                throw new BadRequestException(`Only shipped orders can be returned (this one is ${order.status}).`);
            }
            const touch = order.stockState === 'DEDUCTED' ? await this.restoreStock(manager, order, actor) : undefined;
            await this.setStatus(manager, order, 'RETURNED', actor, note ?? null, { returnedAt: new Date() });
            return touch;
        });
    }

    /** Manual override, e.g. for a carrier without tracking. */
    async markDelivered(id: string, actor: OrderActor, note?: string | null): Promise<AdminOrder<Date>> {
        return this.mutate(id, async (order, manager) => {
            this.assertWeb(order);
            if (order.status !== 'CONFIRMED' && order.status !== 'SHIPPED') {
                throw new BadRequestException(`Only shipped orders can be delivered (this one is ${order.status}).`);
            }
            await this.setStatus(manager, order, 'DELIVERED', actor, note ?? null, { deliveredAt: new Date() });
        });
    }

    async addNote(id: string, actor: OrderActor, note: string): Promise<AdminOrder<Date>> {
        return this.mutate(id, async (_order, manager) => {
            await this.history.record(id, { type: 'NOTE', actor, message: note }, manager);
        });
    }

    /** Corrections during the confirmation call; delivery is re-priced when it changes. */
    async edit(id: string, actor: OrderActor, dto: OrderEditDto): Promise<AdminOrder<Date>> {
        const order = await this.loadWithItems(id);
        this.assertWeb(order);
        this.assertPending(order);

        const patch: Partial<Order> = {};
        const changed: string[] = [];
        const set = <K extends keyof Order>(key: K, value: Order[K] | undefined, label: string) => {
            if (value === undefined || value === order[key]) return;
            patch[key] = value as Order[K];
            changed.push(label);
        };
        set('customerFirstName', dto.customerFirstName?.trim(), 'first name');
        set('customerLastName', dto.customerLastName?.trim(), 'last name');
        if (dto.customerPhone !== undefined) {
            const phone = localPhone(dto.customerPhone);
            if (!phone) throw new BadRequestException('Enter a valid Algerian mobile number.');
            set('customerPhone', phone, 'phone');
        }
        set('wilayaCode', dto.wilayaCode, 'wilaya');
        set('wilayaName', dto.wilayaName, 'wilaya');
        set('communeCode', dto.communeCode, 'commune');
        set('communeName', dto.communeName, 'commune');
        if (dto.notes !== undefined) set('notes', dto.notes?.trim() || null, 'notes');
        if (patch.customerFirstName !== undefined || patch.customerLastName !== undefined) {
            patch.customerName = [patch.customerFirstName ?? order.customerFirstName, patch.customerLastName ?? order.customerLastName]
                .filter(Boolean)
                .join(' ');
        }

        const destinationChanged = patch.wilayaCode !== undefined || patch.communeCode !== undefined;
        const choice = dto.shipping ?? (order.shippingCarrierCode && order.deliveryType
            ? { carrierCode: order.shippingCarrierCode, deliveryType: order.deliveryType, stopDeskId: order.stopDeskId }
            : null);
        if ((destinationChanged || dto.shipping) && choice) {
            const wilayaCode = patch.wilayaCode ?? order.wilayaCode;
            const communeCode = patch.communeCode ?? order.communeCode;
            if (!wilayaCode || !communeCode) throw new BadRequestException('A wilaya and a commune are required.');
            const parcel = await this.parcels.forProducts(order.items);
            const priced = await this.quotes.price({ wilayaCode, communeCode }, choice, parcel);
            const shippingCost = order.freeShipping ? 0 : roundMoney(priced.price);
            Object.assign(patch, {
                shippingCarrierCode: priced.carrierCode,
                shippingCarrierName: priced.carrierName,
                deliveryType: priced.deliveryType,
                stopDeskId: priced.stopDeskId,
                stopDeskName: priced.stopDeskName,
                shippingCost,
                total: roundMoney(order.subtotal - order.discount + shippingCost + order.taxAmount),
            });
            changed.push(`delivery (${priced.carrierName}, ${priced.deliveryType === 'HOME' ? 'home' : 'stop-desk'}, ${shippingCost} DA)`);
        }
        if (changed.length === 0) return this.detail(id);

        return this.mutate(id, async (locked, manager) => {
            this.assertPending(locked);
            await manager.update(Order, id, patch);
            await this.history.record(id, { type: 'EDIT', actor, message: `Changed: ${[...new Set(changed)].join(', ')}` }, manager);
        });
    }

    // -------------------------------------------------------------- carrier

    /**
     * Creates the parcel at the carrier (or resumes one the shipping service
     * already saved). On failure the error is stored on the order and, when
     * `throwOnError` is false, swallowed so confirmation still succeeds.
     */
    async sendToCarrier(id: string, actor: OrderActor, throwOnError = true): Promise<AdminOrder<Date>> {
        const order = await this.loadWithItems(id);
        this.assertWeb(order);
        if (order.status !== 'CONFIRMED') {
            throw new BadRequestException('Only confirmed orders are sent to the carrier.');
        }
        if (order.trackingNumber && order.shipmentStatus !== 'CANCELLED') {
            throw new BadRequestException(`Already sent (tracking ${order.trackingNumber}).`);
        }
        this.assertShippable(order);

        let shipment: PublicShipment;
        try {
            shipment = await this.createOrResumeShipment(order, await this.shipmentPayload(order));
        } catch (error) {
            const message = messageOf(error);
            await this.dataSource.transaction(async (manager) => {
                await manager.update(Order, id, { shippingError: message });
                await this.history.record(
                    id,
                    { type: 'SHIPMENT', actor, message: `Sending to ${order.shippingCarrierName ?? order.shippingCarrierCode} failed: ${message}` },
                    manager,
                );
            });
            if (throwOnError) throw error instanceof HttpException ? error : new BadRequestException(message);
            return this.detail(id);
        }

        await this.dataSource.transaction(async (manager) => {
            await manager.update(Order, id, {
                shipmentId: shipment.id,
                trackingNumber: shipment.trackingNumber,
                shipmentStatus: shipment.status,
                shipmentRawStatus: shipment.rawStatus,
                carrierFee: shipment.quotedFee,
                shippingError: null,
            });
            await this.history.record(
                id,
                {
                    type: 'SHIPMENT',
                    actor,
                    message: `Parcel created at ${order.shippingCarrierName ?? order.shippingCarrierCode}: ${shipment.trackingNumber}`,
                },
                manager,
            );
        });
        return this.detail(id);
    }

    /** Pulls the latest status, payment and fee from the carrier now. */
    async refreshShipment(id: string, actor: OrderActor): Promise<AdminOrder<Date>> {
        const order = await this.orders.findOne({ where: { id } });
        if (!order) throw new NotFoundException('Order not found');
        if (!order.shipmentId) throw new BadRequestException('This order has no parcel yet.');
        const shipment = await this.shipping.post<PublicShipment>(`shipments/${order.shipmentId}/refresh`);
        await this.applyShipmentState(id, stateOf(shipment), actor);
        return this.detail(id);
    }

    async label(id: string): Promise<{ contentType: string; body: Buffer }> {
        const order = await this.orders.findOne({ where: { id } });
        if (!order?.shipmentId) throw new NotFoundException('This order has no parcel yet.');
        return this.shipping.getRaw(`shipments/${order.shipmentId}/label`);
    }

    /** Status/payment change pushed by the shipping service (webhook or polling). */
    async applyShipmentEvent(event: ShipmentStatusEvent): Promise<void> {
        await this.applyShipmentState(
            event.orderId,
            {
                shipmentId: event.shipmentId,
                trackingNumber: event.trackingNumber,
                status: event.status,
                rawStatus: event.rawStatus || null,
                paymentStatus: event.paymentStatus ?? 'UNPAID',
                deliveryFee: event.deliveryFee ?? null,
                message: event.message ?? null,
            },
            CARRIER_ACTOR,
        );
    }

    private async applyShipmentState(orderId: string, state: ShipmentState, actor: OrderActor): Promise<void> {
        const exists = await this.orders.findOne({ where: { id: orderId } });
        if (!exists) {
            this.logger.warn(`Shipment ${state.shipmentId} points to unknown order ${orderId}`);
            return;
        }
        // An older (cancelled, replaced) parcel must not overwrite the current one.
        if (exists.shipmentId && exists.shipmentId !== state.shipmentId) return;

        await this.mutate(orderId, async (order, manager) => {
            const patch: Partial<Order> = {};
            if (!order.shipmentId) patch.shipmentId = state.shipmentId;
            if (state.trackingNumber && state.trackingNumber !== order.trackingNumber) patch.trackingNumber = state.trackingNumber;
            if (state.deliveryFee !== null && state.deliveryFee !== order.carrierFee) patch.carrierFee = state.deliveryFee;

            const statusChanged = state.status !== order.shipmentStatus || state.rawStatus !== order.shipmentRawStatus;
            if (statusChanged) {
                Object.assign(patch, {
                    shipmentStatus: state.status,
                    shipmentRawStatus: state.rawStatus,
                    shipmentMessage: state.message,
                });
                await this.history.record(
                    orderId,
                    {
                        type: 'SHIPMENT',
                        actor,
                        message: [`Carrier: ${state.rawStatus ?? state.status}`, state.message].filter(Boolean).join(' - '),
                    },
                    manager,
                );
                if (state.status === 'CANCELLED' && order.status === 'CONFIRMED') {
                    patch.shippingError = 'The parcel was cancelled at the carrier. Send it again or cancel the order.';
                }
            }

            const rank = (value: OrderPaymentStatus) => ORDER_PAYMENT_STATUSES.indexOf(value);
            if (rank(state.paymentStatus) > rank(order.paymentStatus)) {
                patch.paymentStatus = state.paymentStatus;
                await this.history.record(
                    orderId,
                    { type: 'PAYMENT', actor, message: `Payment: ${state.paymentStatus}` },
                    manager,
                );
            }
            if (Object.keys(patch).length > 0) {
                await manager.update(Order, orderId, patch);
                Object.assign(order, patch);
            }

            const next = statusFromShipment(order.status, state);
            if (!next) return;
            let touch: StockTouch | undefined;
            if (next === 'RETURNED' && order.stockState === 'DEDUCTED') touch = await this.restoreStock(manager, order, actor);
            const timestamps: Partial<Order> =
                next === 'SHIPPED' ? { shippedAt: new Date() }
                    : next === 'DELIVERED' ? { deliveredAt: new Date(), ...(order.shippedAt ? {} : { shippedAt: new Date() }) }
                        : { returnedAt: new Date() };
            await this.setStatus(manager, order, next, actor, null, timestamps);
            return touch;
        });
    }

    // -------------------------------------------------------------- helpers

    /** Locks the order, runs the change, then refreshes stock caches if stock moved. */
    private async mutate(
        id: string,
        change: (order: Order, manager: EntityManager) => Promise<StockTouch | void | undefined>,
    ): Promise<AdminOrder<Date>> {
        let touch: StockTouch | void | undefined;
        await this.dataSource.transaction(async (manager) => {
            const order = await manager.findOne(Order, { where: { id }, lock: { mode: 'pessimistic_write' } });
            if (!order) throw new NotFoundException('Order not found');
            touch = await change(order, manager);
        });
        if (touch && touch.skuIds.length > 0) await this.stock.invalidate(touch);
        return this.detail(id);
    }

    private async setStatus(
        manager: EntityManager,
        order: Order,
        to: OrderStatus,
        actor: OrderActor,
        message: string | null,
        patch: Partial<Order> = {},
        eventType: 'STATUS' | 'CALL' = 'STATUS',
    ): Promise<void> {
        const from = order.status;
        await manager.update(Order, order.id, { ...patch, status: to });
        Object.assign(order, patch, { status: to });
        // CALL outcomes log their own detailed line.
        if (eventType === 'STATUS' || from !== to) {
            await this.history.record(order.id, { type: 'STATUS', actor, fromStatus: from, toStatus: to, message }, manager);
        }
        // Purchases counted at confirmation/delivery are queued with the status change.
        if (from !== to) await this.conversions.onOrderStatus(manager, order, to);
    }

    private async restoreStock(manager: EntityManager, order: Order, actor: OrderActor): Promise<StockTouch> {
        const touch = await this.stock.restore(manager, order.id);
        await manager.update(Order, order.id, { stockState: 'RESTORED' });
        order.stockState = 'RESTORED';
        await this.history.record(order.id, { type: 'STOCK', actor, message: 'Units put back in stock' }, manager);
        return touch;
    }

    private async loadWithItems(id: string): Promise<Order & { items: OrderItem[] }> {
        const order = await this.orders.findOne({ where: { id }, relations: { items: true } });
        if (!order) throw new NotFoundException('Order not found');
        return order as Order & { items: OrderItem[] };
    }

    private assertWeb(order: Order): void {
        if (order.source !== 'WEB') throw new BadRequestException('Point-of-sale orders have no delivery follow-up.');
    }

    private assertPending(order: Order): void {
        if (!ORDER_PENDING_STATUSES.includes(order.status)) {
            throw new BadRequestException(`This order is already ${order.status}.`);
        }
    }

    /** Everything the carrier needs, checked before any stock moves. */
    private assertShippable(order: Order): void {
        const missing: string[] = [];
        if (!order.shippingCarrierCode || !order.deliveryType) missing.push('delivery company');
        if (order.deliveryType === 'STOP_DESK' && !order.stopDeskId) missing.push('pickup agency');
        if (!order.wilayaCode || !order.communeCode) missing.push('wilaya and commune');
        if (!localPhone(order.customerPhone)) missing.push('valid phone number');
        if (!(order.customerFirstName || order.customerName)) missing.push('customer name');
        if (missing.length > 0) {
            throw new BadRequestException(`Complete the order before confirming: ${missing.join(', ')}.`);
        }
    }

    private async shipmentPayload(order: Order & { items: OrderItem[] }): Promise<CreateShipmentPayload> {
        const [first = '', ...rest] = (order.customerName ?? '').trim().split(/\s+/);
        const firstName = order.customerFirstName || first;
        const lastName = order.customerLastName || rest.join(' ') || firstName;
        const units = new Map<string, number>();
        for (const item of order.items) units.set(item.productName, (units.get(item.productName) ?? 0) + item.quantity);
        const productsDescription = [...units].map(([name, quantity]) => `${name} x${quantity}`).join(', ').slice(0, 500);
        const parcel = await this.parcels.forProducts(order.items);
        return {
            orderId: order.id,
            orderNumber: order.orderNumber,
            carrierCode: order.shippingCarrierCode!,
            deliveryType: order.deliveryType!,
            wilayaCode: order.wilayaCode!,
            communeCode: order.communeCode!,
            stopDeskId: order.deliveryType === 'STOP_DESK' ? order.stopDeskId : null,
            recipient: { firstName, lastName, phone: localPhone(order.customerPhone)! },
            // Everything the customer pays at the door, delivery included.
            codAmount: order.total,
            declaredValue: roundMoney(order.subtotal - order.discount),
            freeShipping: order.freeShipping,
            productsDescription: productsDescription || order.orderNumber,
            ...(parcel ? { parcel } : {}),
            notes: order.notes,
        };
    }

    /** Closes shipments the carrier never accepted (no tracking number) for an order. */
    private async cancelUnsentShipments(orderId: string): Promise<void> {
        const shipments = await this.shipping.get<PublicShipment[]>('shipments', { orderId });
        for (const shipment of shipments) {
            if (shipment.trackingNumber || TERMINAL_SHIPMENT_STATUSES.includes(shipment.status)) continue;
            await this.shipping.post(`shipments/${shipment.id}/cancel`);
        }
    }

    /** A retry after a half-failed attempt resumes the shipment already saved. */
    private async createOrResumeShipment(order: Order, payload: CreateShipmentPayload): Promise<PublicShipment> {
        try {
            return await this.shipping.post<PublicShipment>('shipments', payload);
        } catch (error) {
            if (!(error instanceof HttpException) || error.getStatus() !== 409) throw error;
            const existing = await this.shipping.get<PublicShipment[]>('shipments', { orderId: order.id });
            const active = existing.find((shipment) => !TERMINAL_SHIPMENT_STATUSES.includes(shipment.status));
            if (!active) throw error;
            if (active.trackingNumber) return active;
            return this.shipping.post<PublicShipment>(`shipments/${active.id}/submit`);
        }
    }
}

function stateOf(shipment: PublicShipment): ShipmentState {
    const lastEvent = shipment.events[shipment.events.length - 1];
    return {
        shipmentId: shipment.id,
        trackingNumber: shipment.trackingNumber,
        status: shipment.status,
        rawStatus: shipment.rawStatus,
        paymentStatus: shipment.paymentStatus,
        deliveryFee: shipment.quotedFee,
        message: lastEvent?.message ?? null,
    };
}

/** Dates in history lines are written in Algeria time (the store's time zone). */
function algiersTime(date: Date): string {
    return new Intl.DateTimeFormat('fr-FR', {
        timeZone: 'Africa/Algiers',
        dateStyle: 'short',
        timeStyle: 'short',
    }).format(date);
}

function messageOf(error: unknown): string {
    if (error instanceof HttpException) {
        const response = error.getResponse();
        const message = typeof response === 'string' ? response : (response as { message?: unknown }).message;
        return Array.isArray(message) ? message.join(' ') : String(message ?? error.message);
    }
    return error instanceof Error ? error.message : String(error);
}
