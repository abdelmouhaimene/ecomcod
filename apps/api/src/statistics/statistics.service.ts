import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { STATISTICS_MAX_DAYS, type StatisticsReport } from '@repo/types';
import type { Repository, SelectQueryBuilder } from 'typeorm';
import { OrderEvent } from '../orders/entities/order-event.entity.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { AdsService } from '../ads/ads.service.js';
import { StockMovement } from '../stock/entities/stock-movement.entity.js';
import { computeStatistics, type StatsAgentEvent, type StatsOrder } from './statistics-calculator.js';

/** Algeria stays on UTC+1 all year (no daylight saving). */
const ALGIERS_OFFSET = '+01:00';
const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` of a moment, in Algiers time. */
export function algiersDay(date: Date): string {
    return new Date(date.getTime() + 3_600_000).toISOString().slice(0, 10);
}

export function periodBounds(from: string, to: string): { start: Date; end: Date } {
    const start = new Date(`${from}T00:00:00${ALGIERS_OFFSET}`);
    const last = new Date(`${to}T00:00:00${ALGIERS_OFFSET}`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(last.getTime())) throw new BadRequestException('Invalid dates.');
    if (last < start) throw new BadRequestException('The end date is before the start date.');
    if ((last.getTime() - start.getTime()) / DAY_MS + 1 > STATISTICS_MAX_DAYS) {
        throw new BadRequestException(`Choose at most ${STATISTICS_MAX_DAYS} days.`);
    }
    return { start, end: new Date(last.getTime() + DAY_MS) };
}

const num = (value: string | number | null): number => (value === null ? 0 : Number(value));

@Injectable()
export class StatisticsService {
    constructor(
        @InjectRepository(Order) private readonly orders: Repository<Order>,
        @InjectRepository(OrderItem) private readonly items: Repository<OrderItem>,
        @InjectRepository(StockMovement) private readonly movements: Repository<StockMovement>,
        @InjectRepository(OrderEvent) private readonly events: Repository<OrderEvent>,
        private readonly ads: AdsService,
    ) { }

    async report(from: string, to: string, productId?: string): Promise<StatisticsReport> {
        const { start, end } = periodBounds(from, to);
        const inPeriod = <T extends object>(query: SelectQueryBuilder<T>, alias = 'o'): SelectQueryBuilder<T> =>
            query
                .andWhere(`${alias}.source = 'WEB'`)
                .andWhere(`${alias}.createdAt >= :start AND ${alias}.createdAt < :end`, { start, end })
                .andWhere(
                    productId
                        ? `EXISTS (SELECT 1 FROM order_items fi WHERE fi."orderId" = ${alias}.id AND fi."productId" = :productId)`
                        : '1 = 1',
                    { productId },
                );

        const [orderRows, itemRows, costRows, eventRows, posRow, spend] = await Promise.all([
            inPeriod(this.orders.createQueryBuilder('o'))
                .select([
                    'o.id',
                    'o.status',
                    'o.createdAt',
                    'o.confirmedAt',
                    'o.confirmedById',
                    'o.subtotal',
                    'o.total',
                    'o.carrierFee',
                    'o.paymentStatus',
                    'o.callAttempts',
                    'o.wilayaCode',
                    'o.wilayaName',
                    'o.deliveryType',
                    'o.shippingCarrierCode',
                    'o.shippingCarrierName',
                    'o.cancelReason',
                ])
                .getMany(),
            inPeriod(this.items.createQueryBuilder('i').innerJoin('i.order', 'o'))
                .select(['i.orderId', 'i.productId', 'i.productName', 'i.lineTotal'])
                .getMany(),
            // SALE quantities are negative and RETURN positive: −quantity × cost is the net cost that left.
            inPeriod(this.movements.createQueryBuilder('m').innerJoin('m.order', 'o'))
                .andWhere(`m.sourceType IN ('SALE', 'RETURN')`)
                .select('m.orderId', 'orderId')
                .addSelect('m.productId', 'productId')
                .addSelect('SUM(-m.quantity * m.unitPrice)', 'cost')
                .groupBy('m.orderId')
                .addGroupBy('m.productId')
                .getRawMany<{ orderId: string; productId: string; cost: string }>(),
            inPeriod(this.events.createQueryBuilder('e').innerJoin('e.order', 'o'))
                .andWhere(`e.actorType = 'ADMIN' AND e.actorId IS NOT NULL`)
                .andWhere(`(e.type = 'CALL' OR (e.type = 'STATUS' AND e.toStatus IN ('CONFIRMED', 'CANCELLED')))`)
                .select(['e.orderId', 'e.type', 'e.toStatus', 'e.actorId', 'e.actorName'])
                .getMany(),
            productId
                ? this.items
                      .createQueryBuilder('i')
                      .innerJoin('i.order', 'o')
                      .where(`o.source = 'POS'`)
                      .andWhere('o.createdAt >= :start AND o.createdAt < :end', { start, end })
                      .andWhere(`o.status <> 'CANCELLED'`)
                      .andWhere('i.productId = :productId', { productId })
                      .select('COUNT(DISTINCT o.id)', 'orders')
                      .addSelect('COALESCE(SUM(i.lineTotal), 0)', 'revenue')
                      .getRawOne<{ orders: string; revenue: string }>()
                : this.orders
                      .createQueryBuilder('o')
                      .where(`o.source = 'POS'`)
                      .andWhere('o.createdAt >= :start AND o.createdAt < :end', { start, end })
                      .andWhere(`o.status <> 'CANCELLED'`)
                      .select('COUNT(*)', 'orders')
                      .addSelect('COALESCE(SUM(o.total), 0)', 'revenue')
                      .getRawOne<{ orders: string; revenue: string }>(),
            this.ads.periodSpend(from, to, productId),
        ]);

        const orders: StatsOrder[] = orderRows.map((order) => ({
            id: order.id,
            status: order.status,
            day: algiersDay(order.createdAt),
            createdAt: order.createdAt,
            confirmedAt: order.confirmedAt,
            confirmedById: order.confirmedById,
            subtotal: order.subtotal,
            total: order.total,
            carrierFee: order.carrierFee,
            paymentStatus: order.paymentStatus,
            callAttempts: order.callAttempts,
            wilayaCode: order.wilayaCode,
            wilayaName: order.wilayaName,
            deliveryType: order.deliveryType,
            carrierCode: order.shippingCarrierCode,
            carrierName: order.shippingCarrierName,
            cancelReason: order.cancelReason,
        }));
        const events: StatsAgentEvent[] = eventRows.map((event) => ({
            orderId: event.orderId,
            kind: event.type === 'CALL' ? 'CALL' : event.toStatus === 'CONFIRMED' ? 'CONFIRMED' : 'CANCELLED',
            actorId: event.actorId!,
            actorName: event.actorName,
        }));

        return computeStatistics({
            from,
            to,
            orders,
            items: itemRows.map((item) => ({
                orderId: item.orderId,
                productId: item.productId,
                productName: item.productName,
                lineTotal: item.lineTotal,
            })),
            costs: costRows.map((row) => ({ orderId: row.orderId, productId: row.productId, cost: num(row.cost) })),
            events,
            pos: { orders: num(posRow?.orders ?? null), revenue: num(posRow?.revenue ?? null) },
            productId,
            spend,
        });
    }
}
