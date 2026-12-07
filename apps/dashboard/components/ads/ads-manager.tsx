'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    AD_CURRENCIES,
    AD_IMPORT_MAX_ROWS,
    AD_PLATFORMS,
    AdminRole,
    type AdAccountSummary,
    type AdCampaignSummary,
    type AdCurrency,
    type AdImportResult,
    type AdPlatform,
    type AdSpendEntry,
    type AdTopUpSummary,
    type PublicProduct,
} from '@repo/types';
import { readAdExport, type ParsedImport } from '../../lib/ad-import';
import { AdminApiError, adminApi } from '../../lib/admin-api';
import type { Locale, TranslationKey } from '../../lib/i18n';
import { useAuth } from '../providers/auth-provider';
import { useDashboard } from '../providers/dashboard-provider';

type Translate = (key: TranslationKey) => string;

const PLATFORM_LABEL: Record<AdPlatform, string> = {
    META: 'Meta',
    TIKTOK: 'TikTok',
    GOOGLE: 'Google Ads',
    OTHER: '—',
};

const RATE_SOURCE_KEY: Record<AdAccountSummary['rateSource'], TranslationKey> = {
    DZD: 'adRateDzd',
    TOPUPS: 'adRateTopUps',
    DEFAULT: 'adRateDefault',
    NONE: 'adRateNone',
};

const SOURCE_KEY: Record<AdSpendEntry['source'], TranslationKey> = {
    MANUAL: 'adSourceManual',
    CSV: 'adSourceCsv',
    API: 'adSourceApi',
};

/** Today in Algiers (UTC+1 all year), `YYYY-MM-DD`. */
function today(): string {
    return new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
}

function shiftDay(day: string, days: number): string {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function apiMessage(caught: unknown, fallback: string): string {
    return caught instanceof AdminApiError ? caught.message : fallback;
}

function useFormat(locale: Locale) {
    const tag = locale === 'ar' ? 'ar-DZ' : locale === 'fr' ? 'fr-DZ' : 'en-US';
    const amount = new Intl.NumberFormat(tag, { maximumFractionDigits: 2 });
    const whole = new Intl.NumberFormat(tag, { maximumFractionDigits: 0 });
    return {
        amount: (value: number, currency: string) => `${amount.format(value)} ${currency}`,
        dzd: (value: number | null) => (value === null ? '—' : `${whole.format(value)} DA`),
        rate: (value: number | null) => (value === null ? '—' : `${amount.format(value)} DA`),
        count: (value: number | null) => (value === null ? '—' : whole.format(value)),
        day: (value: string) =>
            new Date(`${value}T12:00:00Z`).toLocaleDateString(tag, { day: 'numeric', month: 'short', year: 'numeric' }),
    };
}
type Format = ReturnType<typeof useFormat>;

const toNumber = (value: string): number => Number(value.replace(',', '.'));
const isAmount = (value: string, allowZero = false): boolean => {
    const parsed = toNumber(value);
    return value.trim() !== '' && Number.isFinite(parsed) && (allowZero ? parsed >= 0 : parsed > 0);
};

interface Shared {
    t: Translate;
    format: Format;
    accounts: AdAccountSummary[];
    campaigns: AdCampaignSummary[];
    products: PublicProduct[];
    reload: () => Promise<void>;
    notify: (message: string, tone?: 'success' | 'error') => void;
}

export function AdsManager(): React.JSX.Element {
    const { admin } = useAuth();
    const { locale, t } = useDashboard();
    const canManage = admin?.role === AdminRole.SYSTEM || admin?.role === AdminRole.MANAGER;
    const format = useFormat(locale);
    const [accounts, setAccounts] = useState<AdAccountSummary[]>([]);
    const [campaigns, setCampaigns] = useState<AdCampaignSummary[]>([]);
    const [products, setProducts] = useState<PublicProduct[]>([]);
    const [loading, setLoading] = useState(true);
    const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);
    const [spendVersion, setSpendVersion] = useState(0);

    const reload = useCallback(async () => {
        try {
            const [nextAccounts, nextCampaigns] = await Promise.all([adminApi.listAdAccounts(), adminApi.listAdCampaigns()]);
            setAccounts(nextAccounts);
            setCampaigns(nextCampaigns);
            setSpendVersion((version) => version + 1);
        } catch (caught) {
            setNotice({ message: apiMessage(caught, t('adLoadError')), tone: 'error' });
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        if (!canManage) return;
        void reload();
        adminApi
            .listProducts()
            .then((list) => setProducts([...list].sort((a, b) => a.name.localeCompare(b.name))))
            .catch(() => {
                // Campaigns can still be listed; linking waits for the product list.
            });
    }, [canManage, reload]);

    const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => setNotice({ message, tone }), []);

    if (!canManage) {
        return (
            <>
                <header className="page-heading">
                    <h2 className="page-title">{t('adTitle')}</h2>
                </header>
                <div className="notice info" role="note">
                    {t('adManagersOnly')}
                </div>
            </>
        );
    }

    const shared: Shared = { t, format, accounts, campaigns, products, reload, notify };

    return (
        <>
            <header className="page-heading">
                <h2 className="page-title">{t('adTitle')}</h2>
                <p className="page-subtitle">{t('adSubtitle')}</p>
            </header>

            {notice ? (
                <div className={`notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
                    {notice.message}
                </div>
            ) : null}

            {loading ? (
                <div className="state-card">
                    <span className="state-spinner" aria-hidden="true" />
                    <p className="state-text">{t('adLoading')}</p>
                </div>
            ) : (
                <div className="stats-body">
                    <AccountsCard {...shared} />
                    {accounts.length > 0 ? (
                        <>
                            <TopUpsCard {...shared} />
                            <CampaignsCard {...shared} />
                            <div className="stats-two-columns">
                                <ManualSpendCard {...shared} />
                                <ImportCard {...shared} />
                            </div>
                            <SpendHistory {...shared} version={spendVersion} />
                        </>
                    ) : null}
                </div>
            )}
        </>
    );
}

// Accounts

interface AccountForm {
    id: string | null;
    platform: AdPlatform;
    name: string;
    externalId: string;
    currency: AdCurrency;
    defaultRate: string;
}

const EMPTY_ACCOUNT: AccountForm = { id: null, platform: 'META', name: '', externalId: '', currency: 'USD', defaultRate: '' };

function AccountsCard({ t, format, accounts, reload, notify }: Shared): React.JSX.Element {
    const [form, setForm] = useState<AccountForm | null>(accounts.length === 0 ? EMPTY_ACCOUNT : null);
    const [saving, setSaving] = useState(false);

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!form) return;
        if (form.defaultRate.trim() !== '' && !isAmount(form.defaultRate)) {
            notify(t('adInvalidRate'), 'error');
            return;
        }
        setSaving(true);
        try {
            const payload = {
                platform: form.platform,
                name: form.name.trim(),
                externalId: form.externalId.trim() || null,
                currency: form.currency,
                defaultRate: form.currency === 'DZD' || form.defaultRate.trim() === '' ? null : toNumber(form.defaultRate),
            };
            if (form.id) await adminApi.updateAdAccount(form.id, payload);
            else await adminApi.createAdAccount(payload);
            notify(t('adAccountSaved'));
            setForm(null);
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        } finally {
            setSaving(false);
        }
    };

    const remove = async (account: AdAccountSummary) => {
        if (!window.confirm(t('adRemoveAccountConfirm'))) return;
        try {
            await adminApi.removeAdAccount(account.id);
            notify(t('adAccountRemoved'));
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        }
    };

    return (
        <section className="section-card">
            <div className="ads-card-head">
                <div>
                    <h3 className="section-title">{t('adAccounts')}</h3>
                    <p className="field-hint">{t('adAccountsHint')}</p>
                </div>
                {form === null ? (
                    <button type="button" className="button primary small" onClick={() => setForm(EMPTY_ACCOUNT)}>
                        {t('adAddAccount')}
                    </button>
                ) : null}
            </div>

            {form ? (
                <form className="ads-form" onSubmit={(event) => void save(event)}>
                    <div className="ads-form-grid">
                        <label className="field">
                            <span className="field-label">{t('adPlatform')}</span>
                            <select
                                className="field-input"
                                value={form.platform}
                                onChange={(event) => setForm({ ...form, platform: event.target.value as AdPlatform })}
                            >
                                {AD_PLATFORMS.map((platform) => (
                                    <option key={platform} value={platform}>
                                        {platform === 'OTHER' ? t('adOtherPlatform') : PLATFORM_LABEL[platform]}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="field">
                            <span className="field-label">{t('adAccountName')}</span>
                            <input
                                className="field-input"
                                required
                                maxLength={100}
                                value={form.name}
                                onChange={(event) => setForm({ ...form, name: event.target.value })}
                            />
                        </label>
                        <label className="field">
                            <span className="field-label">{t('adCurrency')}</span>
                            <select
                                className="field-input"
                                value={form.currency}
                                onChange={(event) => setForm({ ...form, currency: event.target.value as AdCurrency })}
                            >
                                {AD_CURRENCIES.map((currency) => (
                                    <option key={currency} value={currency}>
                                        {currency}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {form.currency !== 'DZD' ? (
                            <label className="field">
                                <span className="field-label">{t('adDefaultRate')}</span>
                                <input
                                    className="field-input"
                                    inputMode="decimal"
                                    placeholder="250"
                                    value={form.defaultRate}
                                    onChange={(event) => setForm({ ...form, defaultRate: event.target.value })}
                                />
                                <span className="field-hint">{t('adDefaultRateHint')}</span>
                            </label>
                        ) : null}
                        <label className="field">
                            <span className="field-label">{t('adExternalId')}</span>
                            <input
                                className="field-input"
                                maxLength={100}
                                placeholder="act_123456789"
                                value={form.externalId}
                                onChange={(event) => setForm({ ...form, externalId: event.target.value })}
                            />
                        </label>
                    </div>
                    <div className="form-actions">
                        {accounts.length > 0 ? (
                            <button type="button" className="button secondary small" onClick={() => setForm(null)}>
                                {t('adCancel')}
                            </button>
                        ) : null}
                        <button type="submit" className="button primary small" disabled={saving || !form.name.trim()}>
                            {t('adSave')}
                        </button>
                    </div>
                </form>
            ) : null}

            {accounts.length > 0 ? (
                <div className="table-scroll">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>{t('adAccountName')}</th>
                                <th>{t('adPlatform')}</th>
                                <th>{t('adCurrency')}</th>
                                <th className="column-right">{t('adRate')}</th>
                                <th className="column-right">{t('adToppedUp')}</th>
                                <th className="column-actions" />
                            </tr>
                        </thead>
                        <tbody>
                            {accounts.map((account) => (
                                <tr key={account.id}>
                                    <td className="table-price">
                                        {account.name}
                                        {account.externalId ? <span className="ads-sub">{account.externalId}</span> : null}
                                    </td>
                                    <td>{account.platform === 'OTHER' ? t('adOtherPlatform') : PLATFORM_LABEL[account.platform]}</td>
                                    <td>{account.currency}</td>
                                    <td className="text-right">
                                        {account.currency === 'DZD' ? '—' : format.rate(account.effectiveRate)}
                                        <span className={account.rateSource === 'NONE' ? 'ads-sub negative' : 'ads-sub'}>
                                            {t(RATE_SOURCE_KEY[account.rateSource])}
                                        </span>
                                    </td>
                                    <td className="text-right">
                                        {account.currency === 'DZD' ? '—' : format.amount(account.toppedUp, account.currency)}
                                        {account.toppedUpDzd > 0 ? <span className="ads-sub">{format.dzd(account.toppedUpDzd)}</span> : null}
                                    </td>
                                    <td className="table-actions">
                                        <button
                                            type="button"
                                            className="button secondary small"
                                            onClick={() =>
                                                setForm({
                                                    id: account.id,
                                                    platform: account.platform,
                                                    name: account.name,
                                                    externalId: account.externalId ?? '',
                                                    currency: account.currency,
                                                    defaultRate: account.defaultRate === null ? '' : String(account.defaultRate),
                                                })
                                            }
                                        >
                                            {t('adEdit')}
                                        </button>{' '}
                                        <button type="button" className="button danger small" onClick={() => void remove(account)}>
                                            {t('adRemove')}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : null}
        </section>
    );
}

// Top-ups

function TopUpsCard({ t, format, accounts, reload, notify }: Shared): React.JSX.Element {
    const foreign = accounts.filter((account) => account.currency !== 'DZD');
    const [topUps, setTopUps] = useState<AdTopUpSummary[]>([]);
    const [form, setForm] = useState({ accountId: foreign[0]?.id ?? '', date: today(), amount: '', amountDzd: '', note: '' });
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        try {
            setTopUps(await adminApi.listAdTopUps());
        } catch {
            // The list stays empty; adding still works.
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load, accounts]);

    if (foreign.length === 0) return <></>;
    const account = foreign.find((item) => item.id === form.accountId) ?? foreign[0]!;
    const preview =
        isAmount(form.amount) && isAmount(form.amountDzd) ? toNumber(form.amountDzd) / toNumber(form.amount) : null;

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        if (preview === null) return;
        setSaving(true);
        try {
            await adminApi.addAdTopUp({
                accountId: account.id,
                date: form.date,
                amount: toNumber(form.amount),
                amountDzd: toNumber(form.amountDzd),
                note: form.note.trim() || null,
            });
            notify(t('adTopUpSaved'));
            setForm({ ...form, amount: '', amountDzd: '', note: '' });
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        } finally {
            setSaving(false);
        }
    };

    const remove = async (id: string) => {
        if (!window.confirm(t('adRemoveTopUpConfirm'))) return;
        try {
            await adminApi.removeAdTopUp(id);
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        }
    };

    const accountName = (id: string) => accounts.find((item) => item.id === id);

    return (
        <section className="section-card">
            <h3 className="section-title">{t('adTopUps')}</h3>
            <p className="section-description">{t('adTopUpsHint')}</p>
            <form className="ads-form" onSubmit={(event) => void save(event)}>
                <div className="ads-form-grid">
                    <label className="field">
                        <span className="field-label">{t('adAccount')}</span>
                        <select
                            className="field-input"
                            value={account.id}
                            onChange={(event) => setForm({ ...form, accountId: event.target.value })}
                        >
                            {foreign.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.name} ({item.currency})
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="field">
                        <span className="field-label">{t('adDate')}</span>
                        <input
                            className="field-input"
                            type="date"
                            required
                            value={form.date}
                            onChange={(event) => setForm({ ...form, date: event.target.value })}
                        />
                    </label>
                    <label className="field">
                        <span className="field-label">
                            {t('adCredited')} ({account.currency})
                        </span>
                        <input
                            className="field-input"
                            inputMode="decimal"
                            required
                            placeholder="100"
                            value={form.amount}
                            onChange={(event) => setForm({ ...form, amount: event.target.value })}
                        />
                    </label>
                    <label className="field">
                        <span className="field-label">{t('adPaidDzd')}</span>
                        <input
                            className="field-input"
                            inputMode="decimal"
                            required
                            placeholder="25000"
                            value={form.amountDzd}
                            onChange={(event) => setForm({ ...form, amountDzd: event.target.value })}
                        />
                        <span className="field-hint">
                            {preview === null ? t('adPaidDzdHint') : `${t('adRate')}: ${format.rate(preview)} / ${account.currency}`}
                        </span>
                    </label>
                    <label className="field">
                        <span className="field-label">{t('adNote')}</span>
                        <input
                            className="field-input"
                            maxLength={200}
                            value={form.note}
                            onChange={(event) => setForm({ ...form, note: event.target.value })}
                        />
                    </label>
                </div>
                <div className="form-actions">
                    <button type="submit" className="button primary small" disabled={saving || preview === null}>
                        {t('adAddTopUp')}
                    </button>
                </div>
            </form>
            {topUps.length > 0 ? (
                <div className="table-scroll">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>{t('adDate')}</th>
                                <th>{t('adAccount')}</th>
                                <th className="column-right">{t('adCredited')}</th>
                                <th className="column-right">{t('adPaidDzd')}</th>
                                <th className="column-right">{t('adRate')}</th>
                                <th>{t('adNote')}</th>
                                <th className="column-actions" />
                            </tr>
                        </thead>
                        <tbody>
                            {topUps.map((topUp) => {
                                const owner = accountName(topUp.accountId);
                                return (
                                    <tr key={topUp.id}>
                                        <td>{format.day(topUp.date)}</td>
                                        <td>{owner?.name ?? '—'}</td>
                                        <td className="text-right">{format.amount(topUp.amount, owner?.currency ?? '')}</td>
                                        <td className="text-right">{format.dzd(topUp.amountDzd)}</td>
                                        <td className="text-right">{format.rate(topUp.rate)}</td>
                                        <td>{topUp.note ?? ''}</td>
                                        <td className="table-actions">
                                            <button type="button" className="button danger small" onClick={() => void remove(topUp.id)}>
                                                {t('adRemove')}
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ) : null}
        </section>
    );
}

// Campaigns

function CampaignsCard({ t, format, accounts, campaigns, products, reload, notify }: Shared): React.JSX.Element {
    const [form, setForm] = useState({ accountId: accounts[0]?.id ?? '', name: '', externalId: '', productId: '' });
    const [saving, setSaving] = useState(false);
    const unlinked = campaigns.filter((campaign) => !campaign.productId).length;

    const create = async (event: React.FormEvent) => {
        event.preventDefault();
        setSaving(true);
        try {
            await adminApi.createAdCampaign({
                accountId: form.accountId || accounts[0]!.id,
                name: form.name.trim(),
                externalId: form.externalId.trim() || null,
                productId: form.productId || null,
            });
            notify(t('adCampaignSaved'));
            setForm({ ...form, name: '', externalId: '', productId: '' });
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        } finally {
            setSaving(false);
        }
    };

    const link = async (campaign: AdCampaignSummary, productId: string) => {
        try {
            await adminApi.updateAdCampaign(campaign.id, {
                accountId: campaign.accountId,
                name: campaign.name,
                externalId: campaign.externalId,
                productId: productId || null,
            });
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        }
    };

    const remove = async (campaign: AdCampaignSummary) => {
        if (!window.confirm(t('adRemoveCampaignConfirm'))) return;
        try {
            await adminApi.removeAdCampaign(campaign.id);
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        }
    };

    return (
        <section className="section-card">
            <h3 className="section-title">{t('adCampaigns')}</h3>
            <p className="section-description">{t('adCampaignsHint')}</p>
            {unlinked > 0 ? (
                <div className="notice info" role="note">
                    {unlinked} {t('adUnlinkedNote')}
                </div>
            ) : null}
            <form className="ads-form" onSubmit={(event) => void create(event)}>
                <div className="ads-form-grid">
                    <label className="field">
                        <span className="field-label">{t('adAccount')}</span>
                        <select
                            className="field-input"
                            value={form.accountId}
                            onChange={(event) => setForm({ ...form, accountId: event.target.value })}
                        >
                            {accounts.map((account) => (
                                <option key={account.id} value={account.id}>
                                    {account.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="field">
                        <span className="field-label">{t('adCampaignName')}</span>
                        <input
                            className="field-input"
                            required
                            maxLength={200}
                            value={form.name}
                            onChange={(event) => setForm({ ...form, name: event.target.value })}
                        />
                    </label>
                    <label className="field">
                        <span className="field-label">{t('adProduct')}</span>
                        <select
                            className="field-input"
                            value={form.productId}
                            onChange={(event) => setForm({ ...form, productId: event.target.value })}
                        >
                            <option value="">{t('adNoProduct')}</option>
                            {products.map((product) => (
                                <option key={product.id} value={product.id}>
                                    {product.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="field">
                        <span className="field-label">{t('adCampaignId')}</span>
                        <input
                            className="field-input"
                            maxLength={100}
                            value={form.externalId}
                            onChange={(event) => setForm({ ...form, externalId: event.target.value })}
                        />
                    </label>
                </div>
                <div className="form-actions">
                    <button type="submit" className="button primary small" disabled={saving || !form.name.trim()}>
                        {t('adAddCampaign')}
                    </button>
                </div>
            </form>
            {campaigns.length === 0 ? (
                <p className="empty-state">{t('adNoCampaigns')}</p>
            ) : (
                <div className="table-scroll">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>{t('adCampaignName')}</th>
                                <th>{t('adAccount')}</th>
                                <th>{t('adProduct')}</th>
                                <th className="column-right">{t('adTotalSpend')}</th>
                                <th>{t('adPeriod')}</th>
                                <th className="column-actions" />
                            </tr>
                        </thead>
                        <tbody>
                            {campaigns.map((campaign) => (
                                <tr key={campaign.id}>
                                    <td className="table-price">
                                        {campaign.name}
                                        {campaign.externalId ? <span className="ads-sub">{campaign.externalId}</span> : null}
                                    </td>
                                    <td>{campaign.accountName}</td>
                                    <td>
                                        <select
                                            className={campaign.productId ? 'field-input ads-inline-select' : 'field-input ads-inline-select missing'}
                                            aria-label={`${t('adProduct')}: ${campaign.name}`}
                                            value={campaign.productId ?? ''}
                                            onChange={(event) => void link(campaign, event.target.value)}
                                        >
                                            <option value="">{t('adNoProduct')}</option>
                                            {products.map((product) => (
                                                <option key={product.id} value={product.id}>
                                                    {product.name}
                                                </option>
                                            ))}
                                        </select>
                                    </td>
                                    <td className="text-right">
                                        {format.amount(campaign.totalSpend, campaign.currency)}
                                        {campaign.currency !== 'DZD' ? <span className="ads-sub">{format.dzd(campaign.totalSpendDzd)}</span> : null}
                                    </td>
                                    <td className="table-date">
                                        {campaign.firstDate && campaign.lastDate
                                            ? `${format.day(campaign.firstDate)} → ${format.day(campaign.lastDate)}`
                                            : '—'}
                                    </td>
                                    <td className="table-actions">
                                        <button type="button" className="button danger small" onClick={() => void remove(campaign)}>
                                            {t('adRemove')}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}

// Manual spend

function ManualSpendCard({ t, campaigns, reload, notify }: Shared): React.JSX.Element {
    const [form, setForm] = useState({ campaignId: '', from: today(), to: today(), amount: '', add: false });
    const [saving, setSaving] = useState(false);
    const campaign = campaigns.find((item) => item.id === form.campaignId) ?? campaigns[0];

    if (!campaign) {
        return (
            <section className="section-card">
                <h3 className="section-title">{t('adManualSpend')}</h3>
                <p className="field-hint">{t('adNeedCampaign')}</p>
            </section>
        );
    }

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        setSaving(true);
        try {
            const result = await adminApi.setAdSpend({
                campaignId: campaign.id,
                from: form.from,
                to: form.to,
                amount: toNumber(form.amount),
                add: form.add,
            });
            notify(`${t('adSpendSaved')} (${result.days} ${t('adDays')})`);
            setForm({ ...form, amount: '' });
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <section className="section-card">
            <h3 className="section-title">{t('adManualSpend')}</h3>
            <p className="section-description">{t('adManualSpendHint')}</p>
            <form className="form-stack compact" onSubmit={(event) => void save(event)}>
                <label className="field">
                    <span className="field-label">{t('adCampaign')}</span>
                    <select
                        className="field-input"
                        value={campaign.id}
                        onChange={(event) => setForm({ ...form, campaignId: event.target.value })}
                    >
                        {campaigns.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.name} · {item.accountName}
                            </option>
                        ))}
                    </select>
                </label>
                <div className="field-grid">
                    <label className="field">
                        <span className="field-label">{t('stFrom')}</span>
                        <input
                            className="field-input"
                            type="date"
                            required
                            value={form.from}
                            max={form.to}
                            onChange={(event) => setForm({ ...form, from: event.target.value })}
                        />
                    </label>
                    <label className="field">
                        <span className="field-label">{t('stTo')}</span>
                        <input
                            className="field-input"
                            type="date"
                            required
                            value={form.to}
                            min={form.from}
                            onChange={(event) => setForm({ ...form, to: event.target.value })}
                        />
                    </label>
                </div>
                <label className="field">
                    <span className="field-label">
                        {t('adAmountTotal')} ({campaign.currency})
                    </span>
                    <input
                        className="field-input"
                        inputMode="decimal"
                        required
                        value={form.amount}
                        onChange={(event) => setForm({ ...form, amount: event.target.value })}
                    />
                    <span className="field-hint">{t('adAmountTotalHint')}</span>
                </label>
                <label className="checkbox-field">
                    <input type="checkbox" checked={form.add} onChange={(event) => setForm({ ...form, add: event.target.checked })} />
                    {t('adAddToExisting')}
                </label>
                <div className="form-actions">
                    <button
                        type="submit"
                        className="button primary small"
                        disabled={saving || !isAmount(form.amount, true) || form.to < form.from}
                    >
                        {t('adSaveSpend')}
                    </button>
                </div>
            </form>
        </section>
    );
}

// CSV import

function ImportCard({ t, format, accounts, reload, notify }: Shared): React.JSX.Element {
    const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
    const [fileName, setFileName] = useState('');
    const [parsed, setParsed] = useState<ParsedImport | null>(null);
    const [result, setResult] = useState<AdImportResult | null>(null);
    const [saving, setSaving] = useState(false);
    const account = accounts.find((item) => item.id === accountId) ?? accounts[0]!;

    const summary = useMemo(() => {
        if (!parsed || parsed.rows.length === 0) return null;
        const days = parsed.rows.map((row) => row.date).sort();
        return {
            campaigns: new Set(parsed.rows.map((row) => row.campaignExternalId || row.campaignName.toLowerCase())).size,
            total: Math.round(parsed.rows.reduce((sum, row) => sum + row.amount, 0) * 100) / 100,
            from: days[0]!,
            to: days[days.length - 1]!,
        };
    }, [parsed]);

    const read = async (file: File | undefined) => {
        setResult(null);
        setParsed(null);
        setFileName(file?.name ?? '');
        if (!file) return;
        setParsed(readAdExport(await file.text()));
    };

    const currencyMismatch = parsed?.currency && parsed.currency !== account.currency;
    const tooMany = (parsed?.rows.length ?? 0) > AD_IMPORT_MAX_ROWS;

    const submit = async () => {
        if (!parsed || parsed.rows.length === 0) return;
        setSaving(true);
        try {
            const done = await adminApi.importAdSpend({ accountId: account.id, rows: parsed.rows });
            setResult(done);
            setParsed(null);
            setFileName('');
            notify(t('adImportDone'));
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <section className="section-card">
            <h3 className="section-title">{t('adImport')}</h3>
            <p className="section-description">{t('adImportHint')}</p>
            <div className="form-stack compact">
                <label className="field">
                    <span className="field-label">{t('adAccount')}</span>
                    <select className="field-input" value={account.id} onChange={(event) => setAccountId(event.target.value)}>
                        {accounts.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.name} ({item.currency})
                            </option>
                        ))}
                    </select>
                </label>
                <label className="field">
                    <span className="field-label">{t('adCsvFile')}</span>
                    <input
                        className="field-input"
                        type="file"
                        accept=".csv,text/csv,text/plain"
                        onChange={(event) => void read(event.target.files?.[0])}
                    />
                    <span className="field-hint">{fileName ? fileName : t('adCsvFileHint')}</span>
                </label>

                {parsed && parsed.missing.length > 0 ? (
                    <div className="notice error" role="alert">
                        {t('adImportMissing')}
                    </div>
                ) : null}
                {parsed && parsed.missing.length === 0 && parsed.rows.length === 0 ? (
                    <div className="notice error" role="alert">
                        {t('adImportEmpty')}
                    </div>
                ) : null}
                {currencyMismatch ? (
                    <div className="notice error" role="alert">
                        {t('adImportCurrency')} ({parsed.currency} ≠ {account.currency})
                    </div>
                ) : null}
                {tooMany ? (
                    <div className="notice error" role="alert">
                        {t('adImportTooMany')} ({AD_IMPORT_MAX_ROWS})
                    </div>
                ) : null}

                {summary ? (
                    <dl className="stats-ledger">
                        <div>
                            <dt>{t('adPeriod')}</dt>
                            <dd>
                                {format.day(summary.from)} → {format.day(summary.to)}
                            </dd>
                        </div>
                        <div>
                            <dt>{t('adCampaigns')}</dt>
                            <dd>{format.count(summary.campaigns)}</dd>
                        </div>
                        <div>
                            <dt>{t('adLines')}</dt>
                            <dd>{format.count(parsed!.rows.length)}</dd>
                        </div>
                        <div className="stats-ledger-total">
                            <dt>{t('adTotalSpend')}</dt>
                            <dd>{format.amount(summary.total, account.currency)}</dd>
                        </div>
                    </dl>
                ) : null}
                {parsed && (parsed.errors.length > 0 || parsed.skipped > 0) && parsed.missing.length === 0 ? (
                    <p className="field-hint">
                        {parsed.skipped > 0 ? `${parsed.skipped} ${t('adImportSkipped')} ` : ''}
                        {parsed.errors.length > 0 ? `${t('adImportBadDates')}: ${parsed.errors.slice(0, 5).join(', ')}` : ''}
                    </p>
                ) : null}
                {result ? (
                    <div className="notice success" role="status">
                        {format.count(result.rows)} {t('adLines')} · {format.count(result.days)} {t('adDays')} ·{' '}
                        {format.count(result.newCampaigns)} {t('adNewCampaigns')}
                    </div>
                ) : null}
                <div className="form-actions">
                    <button
                        type="button"
                        className="button primary small"
                        disabled={saving || !summary || Boolean(currencyMismatch) || tooMany}
                        onClick={() => void submit()}
                    >
                        {t('adImportButton')}
                    </button>
                </div>
            </div>
        </section>
    );
}

// History

function SpendHistory({ t, format, accounts, reload, notify, version }: Shared & { version: number }): React.JSX.Element {
    const [range, setRange] = useState(() => ({ from: shiftDay(today(), -29), to: today() }));
    const [accountId, setAccountId] = useState('');
    const [entries, setEntries] = useState<AdSpendEntry[]>([]);

    useEffect(() => {
        if (!range.from || !range.to || range.from > range.to) return;
        let active = true;
        adminApi
            .listAdSpend({ ...range, accountId: accountId || undefined })
            .then((rows) => {
                if (active) setEntries(rows);
            })
            .catch((caught: unknown) => notify(apiMessage(caught, t('adLoadError')), 'error'));
        return () => {
            active = false;
        };
    }, [range, accountId, version, notify, t]);

    const totalDzd = entries.reduce((sum, entry) => sum + (entry.amountDzd ?? 0), 0);

    const remove = async (id: string) => {
        if (!window.confirm(t('adRemoveSpendConfirm'))) return;
        try {
            await adminApi.removeAdSpend(id);
            await reload();
        } catch (caught) {
            notify(apiMessage(caught, t('adSaveError')), 'error');
        }
    };

    return (
        <section className="section-card table-card">
            <div className="table-toolbar">
                <h3 className="section-title">{t('adHistory')}</h3>
                <div className="stats-dates">
                    <label className="stats-date">
                        <span>{t('adAccount')}</span>
                        <select className="field-input" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                            <option value="">{t('adAllAccounts')}</option>
                            {accounts.map((account) => (
                                <option key={account.id} value={account.id}>
                                    {account.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="stats-date">
                        <span>{t('stFrom')}</span>
                        <input
                            className="field-input"
                            type="date"
                            value={range.from}
                            max={range.to}
                            onChange={(event) => setRange({ ...range, from: event.target.value })}
                        />
                    </label>
                    <label className="stats-date">
                        <span>{t('stTo')}</span>
                        <input
                            className="field-input"
                            type="date"
                            value={range.to}
                            min={range.from}
                            onChange={(event) => setRange({ ...range, to: event.target.value })}
                        />
                    </label>
                </div>
                <p className="field-hint">
                    {format.count(entries.length)} {t('adLines')} · {format.dzd(totalDzd)}
                </p>
            </div>
            {entries.length === 0 ? (
                <p className="empty-state">{t('adNoSpend')}</p>
            ) : (
                <div className="table-scroll">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>{t('adDate')}</th>
                                <th>{t('adCampaign')}</th>
                                <th>{t('adProduct')}</th>
                                <th className="column-right">{t('adAmount')}</th>
                                <th className="column-right">DZD</th>
                                <th className="column-right">{t('adClicks')}</th>
                                <th className="column-right">{t('adReported')}</th>
                                <th>{t('adSource')}</th>
                                <th className="column-actions" />
                            </tr>
                        </thead>
                        <tbody>
                            {entries.map((entry) => (
                                <tr key={entry.id}>
                                    <td>{format.day(entry.date)}</td>
                                    <td className="table-price">
                                        {entry.campaignName}
                                        <span className="ads-sub">{entry.accountName}</span>
                                    </td>
                                    <td>{entry.productName ?? <span className="ads-sub negative">{t('adNoProduct')}</span>}</td>
                                    <td className="text-right">{format.amount(entry.amount, entry.currency)}</td>
                                    <td className="text-right">{format.dzd(entry.amountDzd)}</td>
                                    <td className="text-right">{format.count(entry.clicks)}</td>
                                    <td className="text-right">{format.count(entry.reportedPurchases)}</td>
                                    <td>{t(SOURCE_KEY[entry.source])}</td>
                                    <td className="table-actions">
                                        <button type="button" className="button danger small" onClick={() => void remove(entry.id)}>
                                            {t('adRemove')}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}
