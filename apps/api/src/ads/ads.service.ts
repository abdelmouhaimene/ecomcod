import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type {
    AdAccountSummary,
    AdCampaignSummary,
    AdImportResult,
    AdSpendEntry,
    AdTopUpSummary,
} from '@repo/types';
import { STATISTICS_MAX_DAYS } from '@repo/types';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import { Product } from '../products/entities/product.entity.js';
import { accountRate, campaignKey, daysOf, mergeImportRows, spreadAmount } from './ad-rules.js';
import type {
    AdAccountDto,
    AdCampaignDto,
    AdImportDto,
    AdSpendDto,
    AdSpendListQueryDto,
    AdTopUpDto,
} from './dto/ads.dto.js';
import { AdAccount } from './entities/ad-account.entity.js';
import { AdCampaign } from './entities/ad-campaign.entity.js';
import { AdSpend } from './entities/ad-spend.entity.js';
import { AdTopUp } from './entities/ad-topup.entity.js';

const num = (value: string | number | null | undefined): number => (value === null || value === undefined ? 0 : Number(value));
const money = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** Spend of a period, ready for the statistics. */
export interface PeriodSpend {
    /** DZD per spend day. */
    byDay: Map<string, number>;
    /** DZD per product (campaigns linked to it). */
    byProduct: Map<string, number>;
    /** DZD of campaigns linked to no product. */
    unlinked: number;
    /** Spend of accounts with no rate, per currency. */
    unconverted: { currency: string; amount: number }[];
    productNames: Map<string, string>;
}

@Injectable()
export class AdsService {
    constructor(
        @InjectRepository(AdAccount) private readonly accounts: Repository<AdAccount>,
        @InjectRepository(AdTopUp) private readonly topUps: Repository<AdTopUp>,
        @InjectRepository(AdCampaign) private readonly campaigns: Repository<AdCampaign>,
        @InjectRepository(AdSpend) private readonly spend: Repository<AdSpend>,
        @InjectRepository(Product) private readonly products: Repository<Product>,
        @InjectDataSource() private readonly dataSource: DataSource,
    ) { }

    // Accounts

    async listAccounts(): Promise<AdAccountSummary<Date>[]> {
        const [accounts, sums] = await Promise.all([
            this.accounts.find({ order: { createdAt: 'ASC' } }),
            this.topUps
                .createQueryBuilder('t')
                .select('t.accountId', 'accountId')
                .addSelect('SUM(t.amount)', 'amount')
                .addSelect('SUM(t.amountDzd)', 'amountDzd')
                .groupBy('t.accountId')
                .getRawMany<{ accountId: string; amount: string; amountDzd: string }>(),
        ]);
        const byAccount = new Map(sums.map((row) => [row.accountId, row]));
        return accounts.map((account) => {
            const sum = byAccount.get(account.id);
            const toppedUp = num(sum?.amount);
            const toppedUpDzd = num(sum?.amountDzd);
            const { rate, source } = accountRate({ ...account, toppedUp, toppedUpDzd });
            return {
                id: account.id,
                platform: account.platform,
                name: account.name,
                externalId: account.externalId,
                currency: account.currency,
                defaultRate: account.defaultRate,
                effectiveRate: rate,
                rateSource: source,
                toppedUp,
                toppedUpDzd,
                createdAt: account.createdAt,
            };
        });
    }

    async createAccount(dto: AdAccountDto): Promise<AdAccountSummary<Date>> {
        const saved = await this.accounts.save(
            this.accounts.create({
                platform: dto.platform,
                name: dto.name,
                externalId: dto.externalId ?? null,
                currency: dto.currency,
                defaultRate: dto.defaultRate ?? null,
            }),
        );
        return this.accountSummary(saved.id);
    }

    async updateAccount(id: string, dto: AdAccountDto): Promise<AdAccountSummary<Date>> {
        const account = await this.findAccount(id);
        // The currency decides how every amount of the account reads.
        if (dto.currency !== account.currency && (await this.hasMoney(id))) {
            throw new BadRequestException('This account already has top-ups or spend: its currency cannot change.');
        }
        await this.accounts.update(id, {
            platform: dto.platform,
            name: dto.name,
            externalId: dto.externalId ?? null,
            currency: dto.currency,
            defaultRate: dto.defaultRate ?? null,
        });
        return this.accountSummary(id);
    }

    async removeAccount(id: string): Promise<void> {
        await this.findAccount(id);
        await this.accounts.delete(id);
    }

    // Top-ups

    async listTopUps(accountId?: string): Promise<AdTopUpSummary<Date>[]> {
        const rows = await this.topUps.find({
            where: accountId ? { accountId } : {},
            order: { date: 'DESC', createdAt: 'DESC' },
            take: 500,
        });
        return rows.map((row) => ({
            id: row.id,
            accountId: row.accountId,
            date: row.date,
            amount: row.amount,
            amountDzd: row.amountDzd,
            rate: Math.round((row.amountDzd / row.amount) * 10_000) / 10_000,
            note: row.note,
            createdAt: row.createdAt,
        }));
    }

    async addTopUp(dto: AdTopUpDto): Promise<AdTopUpSummary<Date>> {
        const account = await this.findAccount(dto.accountId);
        if (account.currency === 'DZD') throw new BadRequestException('A DZD account needs no exchange rate.');
        const saved = await this.topUps.save(
            this.topUps.create({
                accountId: dto.accountId,
                date: dto.date,
                amount: dto.amount,
                amountDzd: dto.amountDzd,
                note: dto.note ?? null,
            }),
        );
        return (await this.listTopUps(dto.accountId)).find((row) => row.id === saved.id)!;
    }

    async removeTopUp(id: string): Promise<void> {
        const result = await this.topUps.delete(id);
        if (!result.affected) throw new NotFoundException('Top-up not found');
    }

    // Campaigns

    async listCampaigns(): Promise<AdCampaignSummary<Date>[]> {
        const [campaigns, totals, rates] = await Promise.all([
            this.campaigns.find({ relations: { account: true, product: true }, order: { createdAt: 'DESC' } }),
            this.spend
                .createQueryBuilder('s')
                .select('s.campaignId', 'campaignId')
                .addSelect('SUM(s.amount)', 'amount')
                .addSelect(`TO_CHAR(MIN(s.date), 'YYYY-MM-DD')`, 'firstDate')
                .addSelect(`TO_CHAR(MAX(s.date), 'YYYY-MM-DD')`, 'lastDate')
                .groupBy('s.campaignId')
                .getRawMany<{ campaignId: string; amount: string; firstDate: string; lastDate: string }>(),
            this.rates(),
        ]);
        const byCampaign = new Map(totals.map((row) => [row.campaignId, row]));
        return campaigns.map((campaign) => {
            const total = byCampaign.get(campaign.id);
            const amount = num(total?.amount);
            const rate = rates.get(campaign.accountId) ?? null;
            return {
                id: campaign.id,
                accountId: campaign.accountId,
                accountName: campaign.account.name,
                platform: campaign.account.platform,
                currency: campaign.account.currency,
                name: campaign.name,
                externalId: campaign.externalId,
                productId: campaign.productId,
                productName: campaign.product?.name ?? null,
                totalSpend: money(amount),
                totalSpendDzd: rate === null ? null : money(amount * rate),
                firstDate: total?.firstDate ?? null,
                lastDate: total?.lastDate ?? null,
                createdAt: campaign.createdAt,
            };
        });
    }

    async createCampaign(dto: AdCampaignDto): Promise<AdCampaignSummary<Date>> {
        await this.findAccount(dto.accountId);
        await this.assertProduct(dto.productId);
        await this.assertExternalFree(dto.accountId, dto.externalId ?? null);
        const saved = await this.campaigns.save(
            this.campaigns.create({
                accountId: dto.accountId,
                name: dto.name,
                externalId: dto.externalId ?? null,
                productId: dto.productId ?? null,
            }),
        );
        return (await this.listCampaigns()).find((row) => row.id === saved.id)!;
    }

    async updateCampaign(id: string, dto: AdCampaignDto): Promise<AdCampaignSummary<Date>> {
        const campaign = await this.campaigns.findOne({ where: { id } });
        if (!campaign) throw new NotFoundException('Campaign not found');
        if (dto.accountId !== campaign.accountId) throw new BadRequestException('A campaign cannot move to another account.');
        await this.assertProduct(dto.productId);
        await this.assertExternalFree(dto.accountId, dto.externalId ?? null, id);
        await this.campaigns.update(id, {
            name: dto.name,
            externalId: dto.externalId ?? null,
            productId: dto.productId ?? null,
        });
        return (await this.listCampaigns()).find((row) => row.id === id)!;
    }

    async removeCampaign(id: string): Promise<void> {
        const result = await this.campaigns.delete(id);
        if (!result.affected) throw new NotFoundException('Campaign not found');
    }

    // Spend

    async listSpend(query: AdSpendListQueryDto): Promise<AdSpendEntry[]> {
        this.assertRange(query.from, query.to);
        const qb = this.spend
            .createQueryBuilder('s')
            .innerJoinAndSelect('s.campaign', 'c')
            .innerJoinAndSelect('c.account', 'a')
            .leftJoinAndSelect('c.product', 'p')
            .where('s.date BETWEEN :from AND :to', { from: query.from, to: query.to })
            .orderBy('s.date', 'DESC')
            .addOrderBy('c.name', 'ASC')
            .take(2000);
        if (query.accountId) qb.andWhere('c.accountId = :accountId', { accountId: query.accountId });
        if (query.campaignId) qb.andWhere('s.campaignId = :campaignId', { campaignId: query.campaignId });
        const [rows, rates] = await Promise.all([qb.getMany(), this.rates()]);
        return rows.map((row) => {
            const rate = rates.get(row.campaign.accountId) ?? null;
            return {
                id: row.id,
                campaignId: row.campaignId,
                campaignName: row.campaign.name,
                accountName: row.campaign.account.name,
                productName: row.campaign.product?.name ?? null,
                currency: row.campaign.account.currency,
                date: row.date,
                amount: row.amount,
                amountDzd: rate === null ? null : money(row.amount * rate),
                impressions: row.impressions,
                clicks: row.clicks,
                reportedPurchases: row.reportedPurchases,
                source: row.source,
            };
        });
    }

    /** Records an amount for a day or spreads it evenly over a range, replacing (or adding to) those days. */
    async setSpend(dto: AdSpendDto): Promise<{ days: number }> {
        this.assertRange(dto.from, dto.to);
        const campaign = await this.campaigns.findOne({ where: { id: dto.campaignId } });
        if (!campaign) throw new NotFoundException('Campaign not found');
        const days = spreadAmount(dto.from, dto.to, dto.amount);
        await this.dataSource.transaction(async (manager) => {
            for (const day of days) {
                await this.upsertSpend(manager, {
                    campaignId: campaign.id,
                    date: day.date,
                    amount: day.amount,
                    source: 'MANUAL',
                    add: dto.add ?? false,
                });
            }
        });
        return { days: days.length };
    }

    async removeSpend(id: string): Promise<void> {
        const result = await this.spend.delete(id);
        if (!result.affected) throw new NotFoundException('Spend line not found');
    }

    /**
     * Imports an Ads Manager export: campaigns are matched by platform id,
     * else by name, and created when new; each campaign-day replaces what
     * was recorded, so importing the same export twice changes nothing.
     */
    async importSpend(dto: AdImportDto): Promise<AdImportResult> {
        await this.findAccount(dto.accountId);
        const rows = mergeImportRows(dto.rows);
        return this.dataSource.transaction(async (manager) => {
            const existing = await manager.find(AdCampaign, { where: { accountId: dto.accountId } });
            const byKey = new Map<string, AdCampaign>();
            for (const campaign of existing) {
                if (campaign.externalId) byKey.set(campaignKey({ campaignName: campaign.name, campaignExternalId: campaign.externalId }), campaign);
                const nameKey = campaignKey({ campaignName: campaign.name });
                if (!byKey.has(nameKey)) byKey.set(nameKey, campaign);
            }

            let newCampaigns = 0;
            let amount = 0;
            const days = new Set<string>();
            for (const row of rows) {
                let campaign = byKey.get(campaignKey(row));
                // A campaign first entered by hand gets its platform id from the export.
                if (!campaign && row.campaignExternalId) {
                    const byName = byKey.get(campaignKey({ campaignName: row.campaignName }));
                    if (byName && !byName.externalId) {
                        byName.externalId = row.campaignExternalId;
                        await manager.update(AdCampaign, byName.id, { externalId: row.campaignExternalId });
                        campaign = byName;
                    }
                }
                if (!campaign) {
                    campaign = await manager.save(
                        manager.create(AdCampaign, {
                            accountId: dto.accountId,
                            name: row.campaignName,
                            externalId: row.campaignExternalId ?? null,
                            productId: null,
                        }),
                    );
                    newCampaigns += 1;
                }
                byKey.set(campaignKey(row), campaign);
                byKey.set(campaignKey({ campaignName: row.campaignName }), campaign);

                await this.upsertSpend(manager, {
                    campaignId: campaign.id,
                    date: row.date,
                    amount: row.amount,
                    impressions: row.impressions ?? null,
                    clicks: row.clicks ?? null,
                    reportedPurchases: row.reportedPurchases ?? null,
                    source: 'CSV',
                    add: false,
                });
                amount += row.amount;
                days.add(row.date);
            }
            return { rows: rows.length, days: days.size, newCampaigns, amount: money(amount) };
        });
    }

    /** Spend of `from`..`to` in DZD, by day and by product; `productId` keeps that product's campaigns only. */
    async periodSpend(from: string, to: string, productId?: string): Promise<PeriodSpend> {
        const qb = this.spend
            .createQueryBuilder('s')
            .innerJoin('s.campaign', 'c')
            .innerJoin('c.account', 'a')
            .leftJoin('c.product', 'p')
            .where('s.date BETWEEN :from AND :to', { from, to })
            .select(`TO_CHAR(s.date, 'YYYY-MM-DD')`, 'date')
            .addSelect('c.accountId', 'accountId')
            .addSelect('a.currency', 'currency')
            .addSelect('c.productId', 'productId')
            .addSelect('p.name', 'productName')
            .addSelect('SUM(s.amount)', 'amount')
            .groupBy('s.date')
            .addGroupBy('c.accountId')
            .addGroupBy('a.currency')
            .addGroupBy('c.productId')
            .addGroupBy('p.name');
        if (productId) qb.andWhere('c.productId = :productId', { productId });
        const [rows, rates] = await Promise.all([
            qb.getRawMany<{
                date: string;
                accountId: string;
                currency: string;
                productId: string | null;
                productName: string | null;
                amount: string;
            }>(),
            this.rates(),
        ]);

        const result: PeriodSpend = { byDay: new Map(), byProduct: new Map(), unlinked: 0, unconverted: [], productNames: new Map() };
        const unconverted = new Map<string, number>();
        for (const row of rows) {
            const amount = num(row.amount);
            if (row.productId && row.productName) result.productNames.set(row.productId, row.productName);
            const rate = rates.get(row.accountId) ?? null;
            if (rate === null) {
                unconverted.set(row.currency, (unconverted.get(row.currency) ?? 0) + amount);
                continue;
            }
            const dzd = amount * rate;
            result.byDay.set(row.date, (result.byDay.get(row.date) ?? 0) + dzd);
            if (row.productId) result.byProduct.set(row.productId, (result.byProduct.get(row.productId) ?? 0) + dzd);
            else result.unlinked += dzd;
        }
        result.unconverted = [...unconverted.entries()].map(([currency, amount]) => ({ currency, amount: money(amount) }));
        return result;
    }

    // Helpers

    /** DZD per unit for every account that has a rate. */
    private async rates(): Promise<Map<string, number>> {
        const accounts = await this.listAccounts();
        return new Map(
            accounts.filter((account) => account.effectiveRate !== null).map((account) => [account.id, account.effectiveRate!]),
        );
    }

    private async upsertSpend(
        manager: EntityManager,
        row: {
            campaignId: string;
            date: string;
            amount: number;
            impressions?: number | null;
            clicks?: number | null;
            reportedPurchases?: number | null;
            source: AdSpend['source'];
            add: boolean;
        },
    ): Promise<void> {
        await manager.query(
            `INSERT INTO "ad_spend" ("campaignId", "date", "amount", "impressions", "clicks", "reportedPurchases", "source")
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT ("campaignId", "date") DO UPDATE SET
               "amount" = CASE WHEN $8 THEN "ad_spend"."amount" + EXCLUDED."amount" ELSE EXCLUDED."amount" END,
               "impressions" = COALESCE(EXCLUDED."impressions", "ad_spend"."impressions"),
               "clicks" = COALESCE(EXCLUDED."clicks", "ad_spend"."clicks"),
               "reportedPurchases" = COALESCE(EXCLUDED."reportedPurchases", "ad_spend"."reportedPurchases"),
               "source" = EXCLUDED."source",
               "updatedAt" = now()`,
            [
                row.campaignId,
                row.date,
                row.amount,
                row.impressions ?? null,
                row.clicks ?? null,
                row.reportedPurchases ?? null,
                row.source,
                row.add,
            ],
        );
    }

    private async accountSummary(id: string): Promise<AdAccountSummary<Date>> {
        const summary = (await this.listAccounts()).find((account) => account.id === id);
        if (!summary) throw new NotFoundException('Ad account not found');
        return summary;
    }

    private async findAccount(id: string): Promise<AdAccount> {
        const account = await this.accounts.findOne({ where: { id } });
        if (!account) throw new NotFoundException('Ad account not found');
        return account;
    }

    private async hasMoney(accountId: string): Promise<boolean> {
        const [topUps, spend] = await Promise.all([
            this.topUps.count({ where: { accountId } }),
            this.spend.createQueryBuilder('s').innerJoin('s.campaign', 'c').where('c.accountId = :accountId', { accountId }).getCount(),
        ]);
        return topUps > 0 || spend > 0;
    }

    private async assertProduct(productId: string | null | undefined): Promise<void> {
        if (!productId) return;
        if (!(await this.products.exists({ where: { id: productId } }))) throw new BadRequestException('Product not found.');
    }

    private async assertExternalFree(accountId: string, externalId: string | null, exceptId?: string): Promise<void> {
        if (!externalId) return;
        const other = await this.campaigns.findOne({ where: { accountId, externalId } });
        if (other && other.id !== exceptId) {
            throw new BadRequestException(`Campaign id ${externalId} is already used by "${other.name}".`);
        }
    }

    private assertRange(from: string, to: string): void {
        if (to < from) throw new BadRequestException('The end date is before the start date.');
        if (daysOf(from, to).length > STATISTICS_MAX_DAYS) {
            throw new BadRequestException(`Choose at most ${STATISTICS_MAX_DAYS} days.`);
        }
    }
}
