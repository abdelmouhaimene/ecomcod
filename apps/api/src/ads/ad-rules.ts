import type { AdCurrency, AdImportRow } from '@repo/types';

const cents = (value: number): number => Math.round((value + Number.EPSILON) * 100);

export interface RateInput {
    currency: AdCurrency;
    defaultRate: number | null;
    toppedUp: number;
    toppedUpDzd: number;
}

export interface AccountRate {
    rate: number | null;
    source: 'DZD' | 'TOPUPS' | 'DEFAULT' | 'NONE';
}

/**
 * DZD per unit of the account's currency: what top-ups really cost on
 * average, else the default rate the user set.
 */
export function accountRate(account: RateInput): AccountRate {
    if (account.currency === 'DZD') return { rate: 1, source: 'DZD' };
    if (account.toppedUp > 0 && account.toppedUpDzd > 0) {
        return { rate: Math.round((account.toppedUpDzd / account.toppedUp) * 10_000) / 10_000, source: 'TOPUPS' };
    }
    if (account.defaultRate !== null && account.defaultRate > 0) return { rate: account.defaultRate, source: 'DEFAULT' };
    return { rate: null, source: 'NONE' };
}

/** Every `YYYY-MM-DD` from `from` to `to`, both included. */
export function daysOf(from: string, to: string): string[] {
    const days: string[] = [];
    const cursor = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    while (cursor <= end) {
        days.push(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return days;
}

/** Splits an amount evenly over days, to the cent; the first days take the leftover cents. */
export function spreadAmount(from: string, to: string, amount: number): { date: string; amount: number }[] {
    const days = daysOf(from, to);
    if (days.length === 0) return [];
    const total = cents(amount);
    const base = Math.floor(total / days.length);
    const extra = total - base * days.length;
    return days.map((date, index) => ({ date, amount: (base + (index < extra ? 1 : 0)) / 100 }));
}

const addOptional = (a: number | null | undefined, b: number | null | undefined): number | null =>
    a === null || a === undefined ? (b ?? null) : b === null || b === undefined ? a : a + b;

/** The key an imported campaign is matched on: its platform id, else its name. */
export function campaignKey(row: Pick<AdImportRow, 'campaignName' | 'campaignExternalId'>): string {
    const external = row.campaignExternalId?.trim();
    return external ? `id:${external}` : `name:${row.campaignName.trim().toLowerCase()}`;
}

/**
 * One line per campaign and day: exports broken down by ad set or ad list
 * a campaign several times a day.
 */
export function mergeImportRows(rows: AdImportRow[]): AdImportRow[] {
    const merged = new Map<string, AdImportRow>();
    for (const row of rows) {
        const key = `${campaignKey(row)}|${row.date}`;
        const current = merged.get(key);
        if (!current) {
            merged.set(key, { ...row, campaignName: row.campaignName.trim(), campaignExternalId: row.campaignExternalId?.trim() || null });
            continue;
        }
        current.amount = cents(current.amount + row.amount) / 100;
        current.impressions = addOptional(current.impressions, row.impressions);
        current.clicks = addOptional(current.clicks, row.clicks);
        current.reportedPurchases = addOptional(current.reportedPurchases, row.reportedPurchases);
    }
    return [...merged.values()];
}
