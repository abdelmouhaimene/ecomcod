import type {
    OrderStatus,
    StatisticsAds,
    StatisticsAgentRow,
    StatisticsBreakdownRow,
    StatisticsDay,
    StatisticsFunnel,
    StatisticsMoney,
    StatisticsReason,
    StatisticsReport,
    StatisticsSummary,
} from '@repo/types';

/** One web order of the period, with only what the statistics need. */
export interface StatsOrder {
    id: string;
    status: OrderStatus;
    /** Order day, `YYYY-MM-DD` in Algiers time. */
    day: string;
    createdAt: Date;
    confirmedAt: Date | null;
    confirmedById: string | null;
    subtotal: number;
    total: number;
    carrierFee: number | null;
    paymentStatus: 'UNPAID' | 'COLLECTED' | 'PAID';
    callAttempts: number;
    wilayaCode: string | null;
    wilayaName: string | null;
    deliveryType: 'HOME' | 'STOP_DESK' | null;
    carrierCode: string | null;
    carrierName: string | null;
    cancelReason: string | null;
}

export interface StatsItem {
    orderId: string;
    productId: string;
    productName: string;
    lineTotal: number;
}

/** Net stock cost of one product in one order (sales minus returns). */
export interface StatsCost {
    orderId: string;
    productId: string;
    cost: number;
}

/** Admin actions on the period's orders. */
export interface StatsAgentEvent {
    orderId: string;
    kind: 'CONFIRMED' | 'CANCELLED' | 'CALL';
    actorId: string;
    actorName: string | null;
}

export interface StatsInput {
    from: string;
    to: string;
    orders: StatsOrder[];
    items: StatsItem[];
    costs: StatsCost[];
    events: StatsAgentEvent[];
    pos: { orders: number; revenue: number };
    /** Only orders with this product, and only its part of their money. */
    productId?: string;
    /** Ad spend of the period in DZD (already limited to the product's campaigns when filtered). */
    spend?: StatsSpend;
}

export interface StatsSpend {
    byDay: Map<string, number>;
    byProduct: Map<string, number>;
    unlinked: number;
    unconverted: { currency: string; amount: number }[];
    /** Names of products that spent, for those with no order in the period. */
    productNames?: Map<string, string>;
}

/** Spend against what it brought. */
export function adFigures(
    spend: number,
    row: Pick<StatisticsFunnel, 'placed' | 'confirmed' | 'delivered'> & Pick<StatisticsMoney, 'revenue' | 'grossProfit'>,
): StatisticsAds {
    const adSpend = money(spend);
    const per = (count: number): number | null => (count > 0 && adSpend > 0 ? money(adSpend / count) : null);
    return {
        adSpend,
        netProfit: money(row.grossProfit - adSpend),
        costPerOrder: per(row.placed),
        costPerConfirmed: per(row.confirmed),
        costPerDelivered: per(row.delivered),
        roas: adSpend > 0 ? row.revenue / adSpend : null,
    };
}

const CONFIRMED_STATUSES: readonly OrderStatus[] = ['CONFIRMED', 'SHIPPED', 'DELIVERED', 'RETURNED', 'COMPLETED'];
const PENDING_STATUSES: readonly OrderStatus[] = ['NEW', 'NO_ANSWER', 'POSTPONED'];

const money = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
const rate = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);
const average = (values: number[]): number | null =>
    values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export const isDelivered = (status: OrderStatus): boolean => status === 'DELIVERED' || status === 'COMPLETED';
export const wasConfirmed = (order: Pick<StatsOrder, 'status' | 'confirmedAt'>): boolean =>
    order.confirmedAt !== null || CONFIRMED_STATUSES.includes(order.status);
/**
 * Confirmed and still standing: a customer who cancels before shipping was
 * not really confirmed. Returned parcels stay confirmed; returns count
 * against the delivery rate instead.
 */
export const isConfirmed = (order: Pick<StatsOrder, 'status'>): boolean => CONFIRMED_STATUSES.includes(order.status);

/** An order, or the share of it that belongs to one product. */
interface Slice {
    order: StatsOrder;
    /** Part of the order's money counted here (1 for a whole order). */
    share: number;
    /** Stock cost of the units counted here. */
    cost: number;
    hasCost: boolean;
}

class Bucket {
    readonly funnel: StatisticsFunnel = {
        placed: 0,
        pendingConfirmation: 0,
        confirmed: 0,
        cancelledBeforeConfirmation: 0,
        awaitingShipment: 0,
        inTransit: 0,
        delivered: 0,
        returned: 0,
        cancelledAfterConfirmation: 0,
        confirmationRate: null,
        deliveryRate: null,
        returnRate: null,
        netDeliveryRate: null,
    };
    readonly money: StatisticsMoney = { revenue: 0, productCost: 0, deliveryFees: 0, returnFees: 0, grossProfit: 0 };

    add({ order, share, cost }: Slice): void {
        const f = this.funnel;
        f.placed += 1;
        if (isConfirmed(order)) f.confirmed += 1;
        if (PENDING_STATUSES.includes(order.status)) f.pendingConfirmation += 1;
        else if (order.status === 'CANCELLED') {
            if (wasConfirmed(order)) f.cancelledAfterConfirmation += 1;
            else f.cancelledBeforeConfirmation += 1;
        } else if (order.status === 'CONFIRMED') f.awaitingShipment += 1;
        else if (order.status === 'SHIPPED') f.inTransit += 1;
        else if (order.status === 'RETURNED') f.returned += 1;
        else if (isDelivered(order.status)) f.delivered += 1;

        const fee = (order.carrierFee ?? 0) * share;
        if (isDelivered(order.status)) {
            this.money.revenue += order.total * share;
            this.money.productCost += cost;
            this.money.deliveryFees += fee;
        } else if (order.status === 'RETURNED') {
            this.money.returnFees += fee;
        }
    }

    finish(): StatisticsFunnel & StatisticsMoney {
        const f = this.funnel;
        const m = this.money;
        const revenue = money(m.revenue);
        const productCost = money(m.productCost);
        const deliveryFees = money(m.deliveryFees);
        const returnFees = money(m.returnFees);
        return {
            ...f,
            confirmationRate: rate(f.confirmed, f.placed),
            deliveryRate: rate(f.delivered, f.delivered + f.returned),
            returnRate: rate(f.returned, f.delivered + f.returned),
            netDeliveryRate: rate(f.delivered, f.placed),
            revenue,
            productCost,
            deliveryFees,
            returnFees,
            grossProfit: money(revenue - productCost - deliveryFees - returnFees),
        };
    }
}

class Breakdown {
    private readonly buckets = new Map<string, { label: string; bucket: Bucket }>();

    add(key: string, label: string, slice: Slice): void {
        let entry = this.buckets.get(key);
        if (!entry) {
            entry = { label, bucket: new Bucket() };
            this.buckets.set(key, entry);
        }
        entry.bucket.add(slice);
    }

    /** Most orders first. */
    rows(): StatisticsBreakdownRow[] {
        return [...this.buckets.entries()]
            .map(([key, { label, bucket }]) => ({ key, label, ...bucket.finish(), ads: null }))
            .sort((a, b) => b.placed - a.placed || a.label.localeCompare(b.label));
    }
}

function daysBetween(from: string, to: string): string[] {
    const days: string[] = [];
    const cursor = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    while (cursor <= end) {
        days.push(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return days;
}

const hoursBetween = (start: Date, end: Date): number => (end.getTime() - start.getTime()) / 3_600_000;

export function computeStatistics(input: StatsInput): StatisticsReport {
    const itemsByOrder = new Map<string, StatsItem[]>();
    for (const item of input.items) {
        const list = itemsByOrder.get(item.orderId) ?? [];
        list.push(item);
        itemsByOrder.set(item.orderId, list);
    }
    const costByOrderProduct = new Map<string, number>();
    const costedOrders = new Set<string>();
    for (const row of input.costs) {
        const key = `${row.orderId}:${row.productId}`;
        costByOrderProduct.set(key, (costByOrderProduct.get(key) ?? 0) + row.cost);
        costedOrders.add(row.orderId);
    }

    const total = new Bucket();
    const products = new Breakdown();
    const wilayas = new Breakdown();
    const deliveryTypes = new Breakdown();
    const carriers = new Breakdown();
    const days = new Map(daysBetween(input.from, input.to).map((date) => [date, new Bucket()]));
    const reasons = new Map<string, number>();

    let pipelineValue = 0;
    let awaitingPayout = 0;
    let missingFeeCount = 0;
    let missingCostCount = 0;
    const callAttempts: number[] = [];
    const hoursToConfirm: number[] = [];

    const scopedOrders: StatsOrder[] = [];
    for (const order of input.orders) {
        const items = itemsByOrder.get(order.id) ?? [];
        const orderCost = items.reduce(
            (sum, item, index) =>
                // Several lines of one product share its cost once.
                items.findIndex((other) => other.productId === item.productId) === index
                    ? sum + (costByOrderProduct.get(`${order.id}:${item.productId}`) ?? 0)
                    : sum,
            0,
        );
        const hasCost = costedOrders.has(order.id);

        // An order with several products counts once per product, with its money split by line value.
        const byProduct = new Map<string, { name: string; value: number }>();
        for (const item of items) {
            const entry = byProduct.get(item.productId) ?? { name: item.productName, value: 0 };
            entry.value += item.lineTotal;
            byProduct.set(item.productId, entry);
        }
        const linesValue = [...byProduct.values()].reduce((sum, entry) => sum + entry.value, 0);
        const productSlices = new Map<string, Slice>();
        for (const [productId, entry] of byProduct) {
            productSlices.set(productId, {
                order,
                share: linesValue > 0 ? entry.value / linesValue : 1 / byProduct.size,
                cost: costByOrderProduct.get(`${order.id}:${productId}`) ?? 0,
                hasCost,
            });
        }

        // With a product filter, every figure is that product's part of the order.
        const scoped: Slice | undefined = input.productId
            ? productSlices.get(input.productId)
            : { order, share: 1, cost: orderCost, hasCost };
        if (!scoped) continue;
        scopedOrders.push(order);

        total.add(scoped);
        days.get(order.day)?.add(scoped);
        wilayas.add(
            order.wilayaCode ?? 'NONE',
            order.wilayaCode ? `${order.wilayaCode} - ${order.wilayaName ?? ''}`.trim() : '—',
            scoped,
        );
        deliveryTypes.add(order.deliveryType ?? 'NONE', order.deliveryType ?? 'NONE', scoped);
        carriers.add(order.carrierCode ?? 'NONE', order.carrierName ?? order.carrierCode ?? '—', scoped);
        for (const [productId, slice] of productSlices) {
            if (!input.productId || productId === input.productId) {
                products.add(productId, byProduct.get(productId)!.name, slice);
            }
        }

        const delivered = isDelivered(order.status);
        if (['CONFIRMED', 'SHIPPED'].includes(order.status)) pipelineValue += order.total * scoped.share;
        if (delivered && order.paymentStatus !== 'PAID') awaitingPayout += (order.total - (order.carrierFee ?? 0)) * scoped.share;
        if ((delivered || order.status === 'RETURNED' || order.status === 'SHIPPED') && order.carrierFee === null) {
            missingFeeCount += 1;
        }
        if (delivered && !hasCost) missingCostCount += 1;
        if (order.callAttempts > 0 || !PENDING_STATUSES.includes(order.status)) callAttempts.push(order.callAttempts);
        if (order.confirmedAt) hoursToConfirm.push(hoursBetween(order.createdAt, order.confirmedAt));
        if (order.status === 'CANCELLED') {
            const reason = order.cancelReason?.trim() ?? '';
            reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
        }
    }

    const totals = total.finish();
    const spend = input.spend ?? { byDay: new Map<string, number>(), byProduct: new Map<string, number>(), unlinked: 0, unconverted: [] };
    const totalSpend = [...spend.byDay.values()].reduce((sum, value) => sum + value, 0);
    const ads = adFigures(totalSpend, totals);
    const summary: StatisticsSummary = {
        ...totals,
        ...ads,
        marginRate: totals.revenue > 0 ? totals.grossProfit / totals.revenue : null,
        profitPerDelivered: totals.delivered > 0 ? money(totals.grossProfit / totals.delivered) : null,
        averageOrderValue: totals.delivered > 0 ? money(totals.revenue / totals.delivered) : null,
        pipelineValue: money(pipelineValue),
        awaitingPayout: money(awaitingPayout),
        averageCallAttempts: average(callAttempts),
        averageHoursToConfirm: average(hoursToConfirm),
        missingFeeCount,
        missingCostCount,
        breakEvenCostPerDelivered: totals.delivered > 0 ? money(totals.grossProfit / totals.delivered) : null,
        netProfitPerDelivered: totals.delivered > 0 ? money(ads.netProfit / totals.delivered) : null,
        unlinkedSpend: money(spend.unlinked),
        unconvertedSpend: spend.unconverted,
    };

    const daily: StatisticsDay[] = [...days.entries()].map(([date, bucket]) => {
        const row = bucket.finish();
        return {
            date,
            placed: row.placed,
            confirmed: row.confirmed,
            delivered: row.delivered,
            returned: row.returned,
            revenue: row.revenue,
            grossProfit: row.grossProfit,
            adSpend: money(spend.byDay.get(date) ?? 0),
        };
    });

    // Spend is known per campaign, and campaigns per product: only product rows carry it.
    const byProductRows: StatisticsBreakdownRow[] = products.rows().map((row) => ({ ...row, ads: adFigures(spend.byProduct.get(row.key) ?? 0, row) }));
    for (const [productId, amount] of spend.byProduct) {
        if (amount > 0 && !byProductRows.some((row) => row.key === productId)) {
            byProductRows.push(spendOnlyRow(productId, spend.productNames?.get(productId) ?? '', amount));
        }
    }
    if (!input.productId && spend.unlinked > 0) byProductRows.push(spendOnlyRow(UNLINKED_KEY, '', spend.unlinked));

    const cancelReasons: StatisticsReason[] = [...reasons.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
        .slice(0, 10);

    return {
        from: input.from,
        to: input.to,
        productId: input.productId ?? null,
        summary,
        daily,
        byProduct: byProductRows,
        byWilaya: wilayas.rows(),
        byDeliveryType: deliveryTypes.rows(),
        byCarrier: carriers.rows(),
        agents: agentRows(scopedOrders, input.events),
        cancelReasons,
        pos: { orders: input.pos.orders, revenue: money(input.pos.revenue) },
    };
}

/** Product row key for spend of campaigns linked to no product. */
export const UNLINKED_KEY = 'UNLINKED';

/** A product (or the unlinked campaigns) that spent without any order in the period. */
function spendOnlyRow(key: string, label: string, amount: number): StatisticsBreakdownRow {
    const empty = new Bucket().finish();
    return { key, label, ...empty, ads: adFigures(amount, empty) };
}

function agentRows(orders: StatsOrder[], events: StatsAgentEvent[]): StatisticsAgentRow[] {
    const ordersById = new Map(orders.map((order) => [order.id, order]));
    interface Tally {
        name: string;
        confirmed: number;
        cancelled: number;
        unansweredCalls: number;
        delivered: number;
        returned: number;
        hours: number[];
    }
    const agents = new Map<string, Tally>();
    const tally = (id: string, name: string | null): Tally => {
        let entry = agents.get(id);
        if (!entry) {
            entry = { name: name ?? '—', confirmed: 0, cancelled: 0, unansweredCalls: 0, delivered: 0, returned: 0, hours: [] };
            agents.set(id, entry);
        }
        if (name && entry.name === '—') entry.name = name;
        return entry;
    };

    // Who confirmed comes from the order itself; the name from the confirmation event.
    const confirmNames = new Map<string, string | null>();
    for (const event of events) if (event.kind === 'CONFIRMED') confirmNames.set(event.orderId, event.actorName);
    for (const order of orders) {
        if (!order.confirmedById) continue;
        const entry = tally(order.confirmedById, confirmNames.get(order.id) ?? null);
        // A confirmation the customer cancelled before shipping did not hold.
        if (isConfirmed(order)) entry.confirmed += 1;
        else entry.cancelled += 1;
        if (isDelivered(order.status)) entry.delivered += 1;
        if (order.status === 'RETURNED') entry.returned += 1;
        if (order.confirmedAt) entry.hours.push(hoursBetween(order.createdAt, order.confirmedAt));
    }
    for (const event of events) {
        const order = ordersById.get(event.orderId);
        if (!order) continue;
        if (event.kind === 'CALL') tally(event.actorId, event.actorName).unansweredCalls += 1;
        // Only refusals at the phone count against confirmation, not later cancellations.
        if (event.kind === 'CANCELLED' && !wasConfirmed(order)) tally(event.actorId, event.actorName).cancelled += 1;
    }

    return [...agents.entries()]
        .map(([id, entry]) => ({
            id,
            name: entry.name,
            confirmed: entry.confirmed,
            cancelled: entry.cancelled,
            unansweredCalls: entry.unansweredCalls,
            delivered: entry.delivered,
            returned: entry.returned,
            confirmationRate: rate(entry.confirmed, entry.confirmed + entry.cancelled),
            deliveryRate: rate(entry.delivered, entry.delivered + entry.returned),
            averageHoursToConfirm: average(entry.hours),
        }))
        .sort((a, b) => b.confirmed - a.confirmed || a.name.localeCompare(b.name));
}
