import type { OrderStatus } from '@repo/types';
import { computeStatistics, type StatsInput, type StatsOrder } from './statistics-calculator.js';
import { algiersDay, periodBounds } from './statistics.service.js';

const created = new Date('2026-12-01T09:00:00Z');

function order(id: string, status: OrderStatus, patch: Partial<StatsOrder> = {}): StatsOrder {
    const confirmed = ['CONFIRMED', 'SHIPPED', 'DELIVERED', 'RETURNED', 'COMPLETED'].includes(status);
    return {
        id,
        status,
        day: '2026-12-01',
        createdAt: created,
        confirmedAt: confirmed ? new Date('2026-12-01T11:00:00Z') : null,
        confirmedById: confirmed ? 'agent-1' : null,
        subtotal: 3000,
        total: 3500,
        carrierFee: ['SHIPPED', 'DELIVERED', 'RETURNED', 'COMPLETED'].includes(status) ? 500 : null,
        paymentStatus: 'UNPAID',
        callAttempts: 1,
        wilayaCode: '16',
        wilayaName: 'Alger',
        deliveryType: 'HOME',
        carrierCode: 'yalidine',
        carrierName: 'Yalidine',
        cancelReason: null,
        ...patch,
    };
}

function input(orders: StatsOrder[], patch: Partial<StatsInput> = {}): StatsInput {
    return {
        from: '2026-12-01',
        to: '2026-12-02',
        orders,
        items: orders.map((o) => ({ orderId: o.id, productId: 'p1', productName: 'Watch', lineTotal: o.subtotal })),
        costs: orders
            .filter((o) => ['DELIVERED', 'COMPLETED'].includes(o.status))
            .map((o) => ({ orderId: o.id, productId: 'p1', cost: 1200 })),
        events: [],
        pos: { orders: 0, revenue: 0 },
        ...patch,
    };
}

describe('computeStatistics', () => {
    const orders = [
        order('a', 'DELIVERED'),
        order('b', 'DELIVERED', { paymentStatus: 'PAID' }),
        order('c', 'RETURNED'),
        order('d', 'SHIPPED'),
        order('e', 'CANCELLED', { cancelReason: 'Fake order' }),
        order('f', 'CANCELLED', { cancelReason: 'Fake order', confirmedAt: new Date('2026-12-01T11:00:00Z'), confirmedById: 'agent-1' }),
        order('g', 'NEW', { callAttempts: 0 }),
        order('h', 'NO_ANSWER', { day: '2026-12-02' }),
    ];
    const report = computeStatistics(input(orders));

    it('follows the funnel of the period orders', () => {
        const s = report.summary;
        expect(s.placed).toBe(8);
        expect(s.pendingConfirmation).toBe(2);
        // Cancelled after confirmation (f) does not count; returned (c) does.
        expect(s.confirmed).toBe(4);
        expect(s.cancelledBeforeConfirmation).toBe(1);
        expect(s.cancelledAfterConfirmation).toBe(1);
        expect(s.inTransit).toBe(1);
        expect(s.delivered).toBe(2);
        expect(s.returned).toBe(1);
        expect(s.confirmationRate).toBeCloseTo(4 / 8);
        expect(s.deliveryRate).toBeCloseTo(2 / 3);
        expect(s.returnRate).toBeCloseTo(1 / 3);
        expect(s.netDeliveryRate).toBeCloseTo(2 / 8);
    });

    it('computes profit before ads from delivered and returned orders', () => {
        const s = report.summary;
        expect(s.revenue).toBe(7000);
        expect(s.productCost).toBe(2400);
        expect(s.deliveryFees).toBe(1000);
        expect(s.returnFees).toBe(500);
        expect(s.grossProfit).toBe(3100);
        expect(s.profitPerDelivered).toBe(1550);
        expect(s.pipelineValue).toBe(3500);
        expect(s.awaitingPayout).toBe(3000);
        expect(s.missingCostCount).toBe(0);
    });

    it('divides confirmed orders by all orders placed', () => {
        const mix = computeStatistics(
            input([
                order('1', 'CONFIRMED'),
                order('2', 'CONFIRMED'),
                order('3', 'CONFIRMED'),
                order('4', 'CONFIRMED'),
                order('5', 'RETURNED'),
                order('6', 'CANCELLED', { confirmedAt: new Date('2026-12-01T11:00:00Z'), confirmedById: 'agent-1' }),
                order('7', 'POSTPONED'),
            ]),
        );
        expect(mix.summary.confirmed).toBe(5);
        expect(mix.summary.confirmationRate).toBeCloseTo(5 / 7);
        expect(mix.summary.cancelledAfterConfirmation).toBe(1);
        expect(mix.summary.pendingConfirmation).toBe(1);
    });

    it('groups by order day and lists cancel reasons', () => {
        expect(report.daily.map((d) => [d.date, d.placed])).toEqual([
            ['2026-12-01', 7],
            ['2026-12-02', 1],
        ]);
        expect(report.cancelReasons).toEqual([{ reason: 'Fake order', count: 2 }]);
    });

    it('credits agents only for refusals before confirmation', () => {
        const withEvents = computeStatistics(
            input(orders, {
                events: [
                    { orderId: 'a', kind: 'CONFIRMED', actorId: 'agent-1', actorName: 'sara' },
                    { orderId: 'e', kind: 'CANCELLED', actorId: 'agent-2', actorName: 'amine' },
                    { orderId: 'f', kind: 'CANCELLED', actorId: 'agent-2', actorName: 'amine' },
                    { orderId: 'h', kind: 'CALL', actorId: 'agent-2', actorName: 'amine' },
                ],
            }),
        );
        const [sara, amine] = withEvents.agents;
        // Her confirmation of f was cancelled before shipping: it counts against her.
        expect(sara).toMatchObject({ name: 'sara', confirmed: 4, cancelled: 1, delivered: 2, returned: 1, averageHoursToConfirm: 2 });
        expect(sara.confirmationRate).toBeCloseTo(4 / 5);
        expect(amine).toMatchObject({ name: 'amine', confirmed: 0, cancelled: 1, unansweredCalls: 1, confirmationRate: 0 });
    });

    it('splits a multi-product order by line value', () => {
        const single = [order('x', 'DELIVERED', { subtotal: 4000, total: 4000, carrierFee: 400 })];
        const split = computeStatistics(
            input(single, {
                items: [
                    { orderId: 'x', productId: 'p1', productName: 'Watch', lineTotal: 3000 },
                    { orderId: 'x', productId: 'p2', productName: 'Strap', lineTotal: 1000 },
                ],
                costs: [
                    { orderId: 'x', productId: 'p1', cost: 1500 },
                    { orderId: 'x', productId: 'p2', cost: 200 },
                ],
            }),
        );
        const watch = split.byProduct.find((row) => row.key === 'p1')!;
        const strap = split.byProduct.find((row) => row.key === 'p2')!;
        expect(watch).toMatchObject({ placed: 1, delivered: 1, revenue: 3000, productCost: 1500, deliveryFees: 300, grossProfit: 1200 });
        expect(strap).toMatchObject({ revenue: 1000, productCost: 200, deliveryFees: 100, grossProfit: 700 });
        expect(split.summary.grossProfit).toBe(watch.grossProfit + strap.grossProfit);
    });

    it('limits every figure to one product when filtered', () => {
        const orders = [
            order('x', 'DELIVERED', { subtotal: 4000, total: 4000, carrierFee: 400 }),
            order('y', 'CANCELLED', { cancelReason: 'Too expensive' }),
            order('z', 'NEW'),
        ];
        const filtered = computeStatistics(
            input(orders, {
                productId: 'p1',
                items: [
                    { orderId: 'x', productId: 'p1', productName: 'Watch', lineTotal: 3000 },
                    { orderId: 'x', productId: 'p2', productName: 'Strap', lineTotal: 1000 },
                    { orderId: 'y', productId: 'p2', productName: 'Strap', lineTotal: 1000 },
                    { orderId: 'z', productId: 'p1', productName: 'Watch', lineTotal: 3000 },
                ],
                costs: [
                    { orderId: 'x', productId: 'p1', cost: 1500 },
                    { orderId: 'x', productId: 'p2', cost: 200 },
                ],
            }),
        );
        expect(filtered.productId).toBe('p1');
        expect(filtered.summary).toMatchObject({ placed: 2, confirmed: 1, delivered: 1, revenue: 3000, productCost: 1500, deliveryFees: 300, grossProfit: 1200 });
        expect(filtered.byProduct.map((row) => row.key)).toEqual(['p1']);
        // The cancelled order had only the other product.
        expect(filtered.cancelReasons).toEqual([]);
        expect(filtered.daily.reduce((sum, day) => sum + day.placed, 0)).toBe(2);
    });

    it('puts ad spend against delivered orders', () => {
        const orders = [
            order('a', 'DELIVERED'),
            order('b', 'DELIVERED'),
            order('c', 'RETURNED'),
            order('d', 'CANCELLED'),
        ];
        const report = computeStatistics(
            input(orders, {
                spend: {
                    byDay: new Map([['2026-12-01', 2000], ['2026-12-02', 1000]]),
                    byProduct: new Map([['p1', 2500], ['p9', 100]]),
                    unlinked: 400,
                    unconverted: [{ currency: 'EUR', amount: 5 }],
                    productNames: new Map([['p9', 'Lamp']]),
                },
            }),
        );
        const s = report.summary;
        // Gross profit: 7000 − 2400 cost − 1000 delivery − 500 return fee.
        expect(s.grossProfit).toBe(3100);
        expect(s).toMatchObject({
            adSpend: 3000,
            netProfit: 100,
            costPerOrder: 750,
            costPerConfirmed: 1000,
            costPerDelivered: 1500,
            breakEvenCostPerDelivered: 1550,
            netProfitPerDelivered: 50,
            unlinkedSpend: 400,
            unconvertedSpend: [{ currency: 'EUR', amount: 5 }],
        });
        expect(s.roas).toBeCloseTo(7000 / 3000);
        expect(report.daily.map((day) => day.adSpend)).toEqual([2000, 1000]);

        const watch = report.byProduct.find((row) => row.key === 'p1')!;
        expect(watch.ads).toMatchObject({ adSpend: 2500, costPerDelivered: 1250, netProfit: 600 });
        // Products that spent without orders, and unlinked campaigns, still show their spend.
        expect(report.byProduct.find((row) => row.key === 'p9')).toMatchObject({ label: 'Lamp', placed: 0, ads: { adSpend: 100 } });
        expect(report.byProduct.find((row) => row.key === 'UNLINKED')?.ads?.adSpend).toBe(400);
        expect(report.byWilaya[0].ads).toBeNull();
    });

    it('flags delivered orders without a stock cost', () => {
        const report = computeStatistics(input([order('z', 'DELIVERED')], { costs: [] }));
        expect(report.summary.missingCostCount).toBe(1);
    });
});

describe('period helpers', () => {
    it('uses Algiers days', () => {
        expect(algiersDay(new Date('2026-12-01T23:30:00Z'))).toBe('2026-12-02');
        const { start, end } = periodBounds('2026-12-01', '2026-12-01');
        expect(start.toISOString()).toBe('2026-11-30T23:00:00.000Z');
        expect(end.toISOString()).toBe('2026-12-01T23:00:00.000Z');
    });

    it('refuses reversed or too long ranges', () => {
        expect(() => periodBounds('2026-12-02', '2026-12-01')).toThrow();
        expect(() => periodBounds('2025-01-01', '2026-12-01')).toThrow();
    });
});
