/**
 * Business statistics for web (COD) orders. Every number is grouped by the
 * day the order was placed (Algiers time), so a period's orders are followed
 * through confirmation, shipping and delivery even when those happen later.
 */

/** Inclusive range of order days, `YYYY-MM-DD` in Algiers time. */
export interface StatisticsQuery {
    from: string;
    to: string;
    /** Only orders containing this product, and only its part of their money. */
    productId?: string;
}

/** Where the period's orders are now. */
export interface StatisticsFunnel {
    placed: number;
    /** New, no answer or postponed: not decided yet. */
    pendingConfirmation: number;
    /** Confirmed and not cancelled before shipping (returned parcels included). */
    confirmed: number;
    cancelledBeforeConfirmation: number;
    /** Confirmed, not with the carrier yet. */
    awaitingShipment: number;
    inTransit: number;
    delivered: number;
    returned: number;
    /** Confirmed, then cancelled before shipping. */
    cancelledAfterConfirmation: number;
    /** confirmed ÷ placed; null with no orders. */
    confirmationRate: number | null;
    /** delivered ÷ (delivered + returned). */
    deliveryRate: number | null;
    /** returned ÷ (delivered + returned). */
    returnRate: number | null;
    /** delivered ÷ placed. */
    netDeliveryRate: number | null;
}

/** Money of delivered and returned orders, in DZD. */
export interface StatisticsMoney {
    /** What delivered customers paid (order totals, shipping included). */
    revenue: number;
    /** Buying cost of the units in delivered orders (stock cost when they left). */
    productCost: number;
    /** Carrier fees of delivered parcels. */
    deliveryFees: number;
    /** Carrier fees of returned parcels: paid for nothing. */
    returnFees: number;
    /** revenue − productCost − deliveryFees − returnFees; ads not included. */
    grossProfit: number;
}

/** Ad spend against the orders it brought, in DZD. */
export interface StatisticsAds {
    /** Spend of the period (by spend day), converted at each account's rate. */
    adSpend: number;
    /** grossProfit − adSpend. */
    netProfit: number;
    /** adSpend ÷ orders placed. */
    costPerOrder: number | null;
    costPerConfirmed: number | null;
    /** adSpend ÷ delivered: what a real customer costs. */
    costPerDelivered: number | null;
    /** Delivered revenue ÷ adSpend. */
    roas: number | null;
}

export interface StatisticsSummary extends StatisticsFunnel, StatisticsMoney, StatisticsAds {
    /** grossProfit ÷ revenue. */
    marginRate: number | null;
    profitPerDelivered: number | null;
    averageOrderValue: number | null;
    /** Totals of confirmed orders not delivered or returned yet. */
    pipelineValue: number;
    /** Delivered, carrier has not paid out yet: totals minus their fees. */
    awaitingPayout: number;
    averageCallAttempts: number | null;
    /** From order placed to confirmed. */
    averageHoursToConfirm: number | null;
    /** Shipped orders whose carrier fee is unknown (counted as 0). */
    missingFeeCount: number;
    /** Delivered orders with no recorded stock cost (counted as 0). */
    missingCostCount: number;
    /** Most a delivered order can cost in ads before losing money (profit per delivered before ads). */
    breakEvenCostPerDelivered: number | null;
    netProfitPerDelivered: number | null;
    /** Spend of campaigns not linked to a product: in the totals, in no product row. */
    unlinkedSpend: number;
    /** Spend of accounts with no exchange rate, in their own currencies (left out of adSpend). */
    unconvertedSpend: { currency: string; amount: number }[];
}

export interface StatisticsBreakdownRow extends StatisticsFunnel, StatisticsMoney {
    key: string;
    label: string;
    /** Product rows only (spend is known per campaign, campaigns per product); null elsewhere. */
    ads: StatisticsAds | null;
}

export interface StatisticsAgentRow {
    id: string;
    name: string;
    confirmed: number;
    /** Refused at this agent's call, or confirmed by them then cancelled before shipping. */
    cancelled: number;
    /** No answer and postpone outcomes. */
    unansweredCalls: number;
    /** Of the orders this agent confirmed. */
    delivered: number;
    returned: number;
    confirmationRate: number | null;
    deliveryRate: number | null;
    averageHoursToConfirm: number | null;
}

export interface StatisticsDay {
    date: string;
    placed: number;
    confirmed: number;
    delivered: number;
    returned: number;
    revenue: number;
    grossProfit: number;
    adSpend: number;
}

export interface StatisticsReason {
    reason: string;
    count: number;
}

export interface StatisticsReport {
    from: string;
    to: string;
    productId: string | null;
    summary: StatisticsSummary;
    daily: StatisticsDay[];
    byProduct: StatisticsBreakdownRow[];
    byWilaya: StatisticsBreakdownRow[];
    /** Keys `HOME`, `STOP_DESK` or `NONE`. */
    byDeliveryType: StatisticsBreakdownRow[];
    byCarrier: StatisticsBreakdownRow[];
    agents: StatisticsAgentRow[];
    cancelReasons: StatisticsReason[];
    /** Point-of-sale orders of the period, outside the COD funnel. */
    pos: { orders: number; revenue: number };
}

/** Longest range one report covers. */
export const STATISTICS_MAX_DAYS = 366;
