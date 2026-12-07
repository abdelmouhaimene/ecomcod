/**
 * Ad spend: what the store pays ad platforms, converted to DZD at the rate
 * really paid for the platform's currency (top-ups), and linked to products
 * through campaigns.
 */

export const AD_PLATFORMS = ['META', 'TIKTOK', 'GOOGLE', 'OTHER'] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number];

export const AD_CURRENCIES = ['USD', 'EUR', 'DZD'] as const;
export type AdCurrency = (typeof AD_CURRENCIES)[number];

export const AD_SPEND_SOURCES = ['MANUAL', 'CSV', 'API'] as const;
export type AdSpendSource = (typeof AD_SPEND_SOURCES)[number];

export interface AdAccountPayload {
    platform: AdPlatform;
    name: string;
    /** The platform's account id (Meta `act_…` number, TikTok advertiser id). */
    externalId?: string | null;
    currency: AdCurrency;
    /** DZD per unit of `currency`, used while the account has no top-ups. */
    defaultRate?: number | null;
}

export interface AdAccountSummary<TDate = string> {
    id: string;
    platform: AdPlatform;
    name: string;
    externalId: string | null;
    currency: AdCurrency;
    defaultRate: number | null;
    /** DZD per unit used for this account's spend; null when unknown. */
    effectiveRate: number | null;
    rateSource: 'DZD' | 'TOPUPS' | 'DEFAULT' | 'NONE';
    toppedUp: number;
    toppedUpDzd: number;
    createdAt: TDate;
}

export interface AdTopUpPayload {
    accountId: string;
    /** `YYYY-MM-DD`. */
    date: string;
    /** In the account's currency. */
    amount: number;
    /** What it really cost in DZD. */
    amountDzd: number;
    note?: string | null;
}

export interface AdTopUpSummary<TDate = string> {
    id: string;
    accountId: string;
    date: string;
    amount: number;
    amountDzd: number;
    rate: number;
    note: string | null;
    createdAt: TDate;
}

export interface AdCampaignPayload {
    accountId: string;
    name: string;
    externalId?: string | null;
    /** The product this campaign sells; null when not linked yet. */
    productId?: string | null;
}

export interface AdCampaignSummary<TDate = string> {
    id: string;
    accountId: string;
    accountName: string;
    platform: AdPlatform;
    currency: AdCurrency;
    name: string;
    externalId: string | null;
    productId: string | null;
    productName: string | null;
    /** Everything recorded for this campaign, in the account's currency and in DZD. */
    totalSpend: number;
    totalSpendDzd: number | null;
    firstDate: string | null;
    lastDate: string | null;
    createdAt: TDate;
}

/** Manual spend: one amount for a day, or spread evenly over a range of days. */
export interface AdSpendPayload {
    campaignId: string;
    from: string;
    to: string;
    /** Total for the whole range, in the account's currency. */
    amount: number;
    /** Add to what is already recorded for those days instead of replacing it. */
    add?: boolean;
}

export interface AdSpendEntry {
    id: string;
    campaignId: string;
    campaignName: string;
    accountName: string;
    productName: string | null;
    currency: AdCurrency;
    date: string;
    amount: number;
    amountDzd: number | null;
    impressions: number | null;
    clicks: number | null;
    reportedPurchases: number | null;
    source: AdSpendSource;
}

export interface AdSpendListQuery {
    from: string;
    to: string;
    accountId?: string;
    campaignId?: string;
}

/** One line of an Ads Manager export, already read by the dashboard. */
export interface AdImportRow {
    date: string;
    campaignName: string;
    campaignExternalId?: string | null;
    amount: number;
    impressions?: number | null;
    clicks?: number | null;
    reportedPurchases?: number | null;
}

export interface AdImportPayload {
    accountId: string;
    rows: AdImportRow[];
}

export interface AdImportResult {
    rows: number;
    days: number;
    newCampaigns: number;
    amount: number;
}

/** Most rows one import accepts. */
export const AD_IMPORT_MAX_ROWS = 5000;
