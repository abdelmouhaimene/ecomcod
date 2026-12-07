'use client';

import { useCallback, useEffect, useState } from 'react';
import {
    AdminRole,
    type StatisticsBreakdownRow,
    type StatisticsDay,
    type PublicProduct,
    type StatisticsReport,
} from '@repo/types';
import { AdminApiError, adminApi } from '../../lib/admin-api';
import type { Locale, TranslationKey } from '../../lib/i18n';
import { useAuth } from '../providers/auth-provider';
import { useDashboard } from '../providers/dashboard-provider';

type Translate = (key: TranslationKey) => string;
type BreakdownTab = 'byProduct' | 'byWilaya' | 'byDeliveryType' | 'byCarrier';

const TABS: { key: BreakdownTab; label: TranslationKey }[] = [
    { key: 'byProduct', label: 'stByProduct' },
    { key: 'byWilaya', label: 'stByWilaya' },
    { key: 'byDeliveryType', label: 'stByDeliveryType' },
    { key: 'byCarrier', label: 'stByCarrier' },
];

const PRESETS = ['today', '7', '30', 'month', 'lastMonth', 'year'] as const;
type Preset = (typeof PRESETS)[number];
const PRESET_LABEL: Record<Preset, TranslationKey> = {
    today: 'stToday',
    '7': 'st7Days',
    '30': 'st30Days',
    month: 'stThisMonth',
    lastMonth: 'stLastMonth',
    year: 'stThisYear',
};

/** Today in Algiers (UTC+1 all year), `YYYY-MM-DD`. */
function algiersToday(): string {
    return new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
}

function shiftDay(day: string, days: number): string {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function presetRange(preset: Preset): { from: string; to: string } {
    const today = algiersToday();
    if (preset === 'today') return { from: today, to: today };
    if (preset === '7') return { from: shiftDay(today, -6), to: today };
    if (preset === '30') return { from: shiftDay(today, -29), to: today };
    if (preset === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today };
    const monthStart = `${today.slice(0, 8)}01`;
    if (preset === 'month') return { from: monthStart, to: today };
    const lastMonthEnd = shiftDay(monthStart, -1);
    return { from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd };
}

const intlLocale = (locale: Locale): string => (locale === 'ar' ? 'ar-DZ' : locale === 'fr' ? 'fr-DZ' : 'en-US');

function useFormatters(locale: Locale) {
    const tag = intlLocale(locale);
    const count = new Intl.NumberFormat(tag);
    const amount = new Intl.NumberFormat(tag, { maximumFractionDigits: 0 });
    const percent = new Intl.NumberFormat(tag, { style: 'percent', maximumFractionDigits: 1 });
    const decimal = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 });
    return {
        count: (value: number) => count.format(value),
        money: (value: number | null) => (value === null ? '—' : `${amount.format(value)} DA`),
        percent: (value: number | null) => (value === null ? '—' : percent.format(value)),
        decimal: (value: number | null) => (value === null ? '—' : decimal.format(value)),
        roas: (value: number | null) => (value === null ? '—' : `${decimal.format(value)}×`),
        hours: (value: number | null) =>
            value === null ? '—' : value < 1 ? `${decimal.format(value * 60)} min` : `${decimal.format(value)} h`,
        day: (value: string) =>
            new Date(`${value}T12:00:00Z`).toLocaleDateString(tag, { day: 'numeric', month: 'short' }),
    };
}
type Formatters = ReturnType<typeof useFormatters>;

export function StatisticsManager(): React.JSX.Element {
    const { admin } = useAuth();
    const { locale, t } = useDashboard();
    const canView = admin?.role === AdminRole.SYSTEM || admin?.role === AdminRole.MANAGER;
    const [range, setRange] = useState(() => presetRange('30'));
    const [preset, setPreset] = useState<Preset | null>('30');
    const [report, setReport] = useState<StatisticsReport | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<BreakdownTab>('byProduct');
    const [productId, setProductId] = useState('');
    const [products, setProducts] = useState<PublicProduct[]>([]);
    const format = useFormatters(locale);

    const load = useCallback(async (from: string, to: string, product: string) => {
        setLoading(true);
        setError(null);
        try {
            setReport(await adminApi.statistics({ from, to, productId: product || undefined }));
        } catch (caught) {
            setError(caught instanceof AdminApiError ? caught.message : null);
            setReport(null);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (canView && range.from && range.to && range.from <= range.to) void load(range.from, range.to, productId);
    }, [canView, range, productId, load]);

    useEffect(() => {
        if (!canView) return;
        let active = true;
        adminApi
            .listProducts()
            .then((list) => {
                if (active) setProducts([...list].sort((a, b) => a.name.localeCompare(b.name)));
            })
            .catch(() => {
                // The filter stays at "All products" if the list cannot load.
            });
        return () => {
            active = false;
        };
    }, [canView]);

    if (!canView) {
        return (
            <>
                <header className="page-heading">
                    <h2 className="page-title">{t('stTitle')}</h2>
                </header>
                <div className="notice info" role="note">
                    {t('stManagersOnly')}
                </div>
            </>
        );
    }

    const choosePreset = (next: Preset) => {
        setPreset(next);
        setRange(presetRange(next));
    };

    return (
        <>
            <header className="page-heading">
                <h2 className="page-title">{t('stTitle')}</h2>
                <p className="page-subtitle">{t('stSubtitle')}</p>
            </header>

            <div className="stats-filters">
                <div className="order-tabs" role="group" aria-label={t('stTitle')}>
                    {PRESETS.map((key) => (
                        <button
                            key={key}
                            type="button"
                            className={preset === key ? 'order-tab active' : 'order-tab'}
                            aria-pressed={preset === key}
                            onClick={() => choosePreset(key)}
                        >
                            {t(PRESET_LABEL[key])}
                        </button>
                    ))}
                </div>
                <div className="stats-dates">
                    <label className="stats-date">
                        <span>{t('stProduct')}</span>
                        <select
                            className="field-input stats-product"
                            value={productId}
                            onChange={(event) => setProductId(event.target.value)}
                        >
                            <option value="">{t('stAllProducts')}</option>
                            {products.map((product) => (
                                <option key={product.id} value={product.id}>
                                    {product.name}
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
                            onChange={(event) => {
                                setPreset(null);
                                setRange((current) => ({ ...current, from: event.target.value }));
                            }}
                        />
                    </label>
                    <label className="stats-date">
                        <span>{t('stTo')}</span>
                        <input
                            className="field-input"
                            type="date"
                            value={range.to}
                            min={range.from}
                            onChange={(event) => {
                                setPreset(null);
                                setRange((current) => ({ ...current, to: event.target.value }));
                            }}
                        />
                    </label>
                </div>
            </div>

            {error !== null ? (
                <div className="notice error" role="alert">
                    {error || t('stLoadError')}
                </div>
            ) : null}

            {loading && !report ? (
                <div className="state-card">
                    <span className="state-spinner" aria-hidden="true" />
                    <p className="state-text">{t('stLoading')}</p>
                </div>
            ) : null}

            {report ? (
                <div className={loading ? 'stats-body is-loading' : 'stats-body'} aria-busy={loading}>
                    {report.productId ? (
                        <div className="notice info stats-filter-note" role="note">
                            <span>{t('stProductFilterNote')}</span>
                            <button type="button" className="button secondary small" onClick={() => setProductId('')}>
                                {t('stAllProducts')}
                            </button>
                        </div>
                    ) : null}
                    {report.summary.placed === 0 ? (
                        <div className="notice info" role="note">
                            {t('stNoOrders')}
                        </div>
                    ) : null}
                    <KpiGrid report={report} t={t} format={format} />
                    <div className="stats-two-columns">
                        <FunnelCard report={report} t={t} format={format} />
                        <ProfitCard report={report} t={t} format={format} />
                    </div>
                    <DailyChart days={report.daily} t={t} format={format} />
                    <section className="section-card table-card">
                        <div className="table-toolbar">
                            <h3 className="section-title">{t('stBreakdown')}</h3>
                            <div className="order-tabs" role="tablist">
                                {TABS.map((item) => (
                                    <button
                                        key={item.key}
                                        type="button"
                                        role="tab"
                                        aria-selected={tab === item.key}
                                        className={tab === item.key ? 'order-tab active' : 'order-tab'}
                                        onClick={() => setTab(item.key)}
                                    >
                                        {t(item.label)}
                                        <span className="order-tab-count">{report[item.key].length}</span>
                                    </button>
                                ))}
                            </div>
                            {tab === 'byProduct' ? <p className="field-hint">{t('stProductSplitHint')}</p> : null}
                        </div>
                        <BreakdownTable
                            rows={report[tab]}
                            tab={tab}
                            t={t}
                            format={format}
                            onPickProduct={report.productId ? undefined : setProductId}
                        />
                    </section>
                    <AgentsTable report={report} t={t} format={format} />
                </div>
            ) : null}
        </>
    );
}

interface PartProps {
    report: StatisticsReport;
    t: Translate;
    format: Formatters;
}

function KpiGrid({ report, t, format }: PartProps): React.JSX.Element {
    const s = report.summary;
    const cards: { label: TranslationKey; value: string; note: string }[] = [
        { label: 'stPlaced', value: format.count(s.placed), note: `${format.count(s.pendingConfirmation)} ${t('stPendingNote')}` },
        { label: 'stConfirmationRate', value: format.percent(s.confirmationRate), note: t('stConfirmationNote') },
        { label: 'stDeliveryRate', value: format.percent(s.deliveryRate), note: `${t('stDeliveryNote')} · ${format.count(s.inTransit)} ${t('stInTransit').toLowerCase()}` },
        { label: 'stReturnedOrders', value: format.count(s.returned), note: `${t('stReturnRate')} ${format.percent(s.returnRate)} · ${t('stReturnNote')}` },
        { label: 'stNetDeliveryRate', value: format.percent(s.netDeliveryRate), note: t('stNetDeliveryNote') },
        { label: 'stRevenue', value: format.money(s.revenue), note: `${t('stAovNote')} ${format.money(s.averageOrderValue)}` },
        { label: 'stGrossProfit', value: format.money(s.grossProfit), note: `${t('stMarginNote')} ${format.percent(s.marginRate)}` },
        { label: 'stProfitPerOrder', value: format.money(s.profitPerDelivered), note: `${t('stAvgCalls')} ${format.decimal(s.averageCallAttempts)}` },
        { label: 'stAwaitingPayout', value: format.money(s.awaitingPayout), note: `${format.money(s.pipelineValue)} ${t('stPipelineNote')}` },
        {
            label: 'stAdSpend',
            value: format.money(s.adSpend),
            note: s.unlinkedSpend > 0 ? `${format.money(s.unlinkedSpend)} ${t('stUnlinkedShort')}` : t('stAdSpendNote'),
        },
        {
            label: 'stCostPerDelivered',
            value: format.money(s.costPerDelivered),
            note: `${format.money(s.costPerOrder)} ${t('stPerOrder')} · ${format.money(s.costPerConfirmed)} ${t('stPerConfirmed')}`,
        },
        { label: 'stRoas', value: format.roas(s.roas), note: t('stRoasNote') },
        {
            label: 'stNetProfit',
            value: format.money(s.netProfit),
            note: `${format.money(s.netProfitPerDelivered)} ${t('stPerDelivered')} · ${t('stBreakEven')} ${format.money(s.breakEvenCostPerDelivered)}`,
        },
    ];
    return (
        <div className="stat-grid">
            {cards.map((card) => (
                <article className="stat-card" key={card.label}>
                    <span className="stat-label">{t(card.label)}</span>
                    <strong
                        className={
                            (card.label === 'stGrossProfit' && s.grossProfit < 0) ||
                            (card.label === 'stNetProfit' && s.netProfit < 0) ||
                            (card.label === 'stReturnedOrders' && s.returned > 0)
                                ? 'stat-value negative'
                                : 'stat-value'
                        }
                    >
                        {card.value}
                    </strong>
                    <span className="stat-note">{card.note}</span>
                </article>
            ))}
        </div>
    );
}

function FunnelCard({ report, t, format }: PartProps): React.JSX.Element {
    const s = report.summary;
    const shipped = s.inTransit + s.delivered + s.returned;
    const steps: { label: TranslationKey; value: number }[] = [
        { label: 'stPlaced', value: s.placed },
        { label: 'stConfirmed', value: s.confirmed },
        { label: 'stShipped', value: shipped },
        { label: 'stDelivered', value: s.delivered },
    ];
    const side: { label: TranslationKey; value: number }[] = [
        { label: 'stPending', value: s.pendingConfirmation },
        { label: 'stCancelledBefore', value: s.cancelledBeforeConfirmation },
        { label: 'stAwaitingShipment', value: s.awaitingShipment },
        { label: 'stCancelledAfter', value: s.cancelledAfterConfirmation },
        { label: 'stInTransit', value: s.inTransit },
        { label: 'stReturned', value: s.returned },
    ];
    return (
        <section className="section-card">
            <h3 className="section-title">{t('stFunnel')}</h3>
            <p className="section-description">{t('stFunnelHint')}</p>
            <ol className="stats-funnel">
                {steps.map((step) => {
                    const share = s.placed > 0 ? step.value / s.placed : 0;
                    return (
                        <li key={step.label}>
                            <div className="stats-funnel-head">
                                <span>{t(step.label)}</span>
                                <span>
                                    <strong>{format.count(step.value)}</strong>{' '}
                                    <span className="stat-note">{format.percent(s.placed > 0 ? share : null)}</span>
                                </span>
                            </div>
                            <div className="stats-bar-track">
                                <div className="stats-bar-fill" style={{ inlineSize: `${share * 100}%` }} />
                            </div>
                        </li>
                    );
                })}
            </ol>
            <ul className="stats-mini-grid">
                {side.map((item) => (
                    <li key={item.label} className="stats-mini-card">
                        <span className="stat-label">{t(item.label)}</span>
                        <strong className="stats-mini-value">{format.count(item.value)}</strong>
                    </li>
                ))}
            </ul>
        </section>
    );
}

function ProfitCard({ report, t, format }: PartProps): React.JSX.Element {
    const s = report.summary;
    const lines: { label: TranslationKey; value: number; sign: '' | '−' }[] = [
        { label: 'stRevenue', value: s.revenue, sign: '' },
        { label: 'stProductCost', value: s.productCost, sign: '−' },
        { label: 'stDeliveryFees', value: s.deliveryFees, sign: '−' },
        { label: 'stReturnFees', value: s.returnFees, sign: '−' },
    ];
    return (
        <section className="section-card">
            <h3 className="section-title">{t('stProfitTitle')}</h3>
            <p className="section-description">{t('stProfitHint')}</p>
            <dl className="stats-ledger">
                {lines.map((line) => (
                    <div key={line.label}>
                        <dt>{t(line.label)}</dt>
                        <dd>
                            {line.value > 0 ? line.sign : ''}
                            {format.money(line.value)}
                        </dd>
                    </div>
                ))}
                <div className="stats-ledger-sub">
                    <dt>{t('stGrossProfit')}</dt>
                    <dd className={s.grossProfit < 0 ? 'negative' : undefined}>{format.money(s.grossProfit)}</dd>
                </div>
                <div>
                    <dt>{t('stAds')}</dt>
                    <dd>
                        {s.adSpend > 0 ? '−' : ''}
                        {format.money(s.adSpend)}
                    </dd>
                </div>
                <div className="stats-ledger-total">
                    <dt>{t('stNetProfit')}</dt>
                    <dd className={s.netProfit < 0 ? 'negative' : undefined}>{format.money(s.netProfit)}</dd>
                </div>
            </dl>
            {s.unconvertedSpend.length > 0 ? (
                <p className="field-hint negative">
                    {t('stUnconverted')}{' '}
                    {s.unconvertedSpend.map((item) => `${format.decimal(item.amount)} ${item.currency}`).join(', ')}
                </p>
            ) : null}
            {s.missingFeeCount > 0 ? (
                <p className="field-hint">
                    {format.count(s.missingFeeCount)} {t('stMissingFees')}
                </p>
            ) : null}
            {s.missingCostCount > 0 ? (
                <p className="field-hint">
                    {format.count(s.missingCostCount)} {t('stMissingCosts')}
                </p>
            ) : null}
        </section>
    );
}

const CHART_HEIGHT = 180;
const AXIS_WIDTH = 36;

function niceMax(value: number): number {
    if (value <= 4) return 4;
    const magnitude = 10 ** Math.floor(Math.log10(value));
    const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= value / 4)! * magnitude;
    return Math.ceil(value / step) * step;
}

function DailyChart({ days, t, format }: { days: StatisticsDay[]; t: Translate; format: Formatters }): React.JSX.Element {
    const [hovered, setHovered] = useState<number | null>(null);
    const max = niceMax(Math.max(0, ...days.map((day) => day.placed)));
    const ticks = [0, max / 2, max];
    const slot = 100 / Math.max(days.length, 1);
    const labelEvery = Math.max(1, Math.ceil(days.length / 8));
    const active = hovered !== null ? days[hovered] : null;

    return (
        <section className="section-card">
            <h3 className="section-title">{t('stDaily')}</h3>
            <p className="section-description">{t('stDailyHint')}</p>
            <div className="stats-chart" onMouseLeave={() => setHovered(null)}>
                <div className="stats-chart-axis" style={{ inlineSize: AXIS_WIDTH }} aria-hidden="true">
                    {ticks
                        .slice()
                        .reverse()
                        .map((tick) => (
                            <span key={tick}>{format.count(tick)}</span>
                        ))}
                </div>
                <div className="stats-chart-plot" style={{ blockSize: CHART_HEIGHT }}>
                    {ticks.map((tick) => (
                        <div key={tick} className="stats-chart-grid" style={{ insetBlockEnd: `${(tick / max) * 100}%` }} />
                    ))}
                    <div className="stats-chart-bars">
                        {days.map((day, index) => (
                            <button
                                key={day.date}
                                type="button"
                                className={hovered === index ? 'stats-chart-slot hovered' : 'stats-chart-slot'}
                                style={{ inlineSize: `${slot}%` }}
                                onMouseEnter={() => setHovered(index)}
                                onFocus={() => setHovered(index)}
                                onBlur={() => setHovered(null)}
                                aria-label={`${format.day(day.date)}: ${format.count(day.placed)} ${t('stOrders')}, ${format.count(day.confirmed)} ${t('stConfirmed')}, ${format.count(day.delivered)} ${t('stDelivered')}, ${format.count(day.returned)} ${t('stReturned')}`}
                            >
                                <span className="stats-chart-bar" style={{ blockSize: `${(day.placed / max) * 100}%` }} />
                            </button>
                        ))}
                    </div>
                    {active ? (
                        <div
                            className="stats-tooltip"
                            role="status"
                            style={{
                                insetInlineStart: `clamp(0px, calc(${(hovered! + 0.5) * slot}% - 90px), calc(100% - 180px))`,
                            }}
                        >
                            <strong>{format.day(active.date)}</strong>
                            <span>
                                {t('stOrders')} <b>{format.count(active.placed)}</b>
                            </span>
                            <span>
                                {t('stConfirmed')} <b>{format.count(active.confirmed)}</b>
                            </span>
                            <span>
                                {t('stDelivered')} <b>{format.count(active.delivered)}</b>
                            </span>
                            <span>
                                {t('stReturned')} <b>{format.count(active.returned)}</b>
                            </span>
                            <span>
                                {t('stAdSpend')} <b>{format.money(active.adSpend)}</b>
                            </span>
                            <span>
                                {t('stNetProfit')} <b>{format.money(active.grossProfit - active.adSpend)}</b>
                            </span>
                        </div>
                    ) : null}
                </div>
            </div>
            <div className="stats-chart-labels" style={{ paddingInlineStart: AXIS_WIDTH }} aria-hidden="true">
                {days.map((day, index) => (
                    <span key={day.date} style={{ inlineSize: `${slot}%` }}>
                        {index % labelEvery === 0 ? format.day(day.date) : ''}
                    </span>
                ))}
            </div>
        </section>
    );
}

function rowLabel(row: StatisticsBreakdownRow, tab: BreakdownTab, t: Translate): string {
    if (tab === 'byDeliveryType') {
        return row.key === 'HOME' ? t('stHome') : row.key === 'STOP_DESK' ? t('stStopDesk') : t('stUnknown');
    }
    if (tab === 'byProduct' && row.key === 'UNLINKED') return t('stUnlinkedCampaigns');
    return row.key === 'NONE' ? t('stUnknown') : row.label;
}

function BreakdownTable({
    rows,
    tab,
    t,
    format,
    onPickProduct,
}: {
    rows: StatisticsBreakdownRow[];
    tab: BreakdownTab;
    t: Translate;
    format: Formatters;
    /** Products table: a name click filters the page to that product. */
    onPickProduct?: (productId: string) => void;
}): React.JSX.Element {
    if (rows.length === 0) return <p className="empty-state">{t('stNoOrders')}</p>;
    const withAds = tab === 'byProduct';
    return (
        <div className="table-scroll">
            <table className="data-table">
                <thead>
                    <tr>
                        <th>{t('stName')}</th>
                        <th className="column-right">{t('stOrders')}</th>
                        <th className="column-right">{t('stConfirmShort')}</th>
                        <th className="column-right">{t('stDeliveryShort')}</th>
                        <th className="column-right">{t('stNetShort')}</th>
                        <th className="column-right">{t('stDelivered')}</th>
                        <th className="column-right">{t('stReturned')}</th>
                        <th className="column-right">{t('stRevenue')}</th>
                        <th className="column-right">{t('stProfit')}</th>
                        {withAds ? (
                            <>
                                <th className="column-right">{t('stSpend')}</th>
                                <th className="column-right">{t('stCostDeliveredShort')}</th>
                                <th className="column-right">{t('stRoas')}</th>
                                <th className="column-right">{t('stNetProfit')}</th>
                            </>
                        ) : null}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row) => (
                        <tr key={row.key}>
                            <td className="table-price">
                                {tab === 'byProduct' && onPickProduct && row.key !== 'UNLINKED' ? (
                                    <button
                                        type="button"
                                        className="stats-link"
                                        title={t('stFilterThisProduct')}
                                        onClick={() => onPickProduct(row.key)}
                                    >
                                        {rowLabel(row, tab, t)}
                                    </button>
                                ) : (
                                    rowLabel(row, tab, t)
                                )}
                            </td>
                            <td className="text-right">{format.count(row.placed)}</td>
                            <td className="text-right">{format.percent(row.confirmationRate)}</td>
                            <td className="text-right">{format.percent(row.deliveryRate)}</td>
                            <td className="text-right">{format.percent(row.netDeliveryRate)}</td>
                            <td className="text-right">{format.count(row.delivered)}</td>
                            <td className="text-right">{format.count(row.returned)}</td>
                            <td className="text-right">{format.money(row.revenue)}</td>
                            <td className={row.grossProfit < 0 ? 'text-right table-price negative' : 'text-right table-price'}>
                                {format.money(row.grossProfit)}
                            </td>
                            {withAds && row.ads ? (
                                <>
                                    <td className="text-right">{format.money(row.ads.adSpend)}</td>
                                    <td className="text-right">{format.money(row.ads.costPerDelivered)}</td>
                                    <td className="text-right">{format.roas(row.ads.roas)}</td>
                                    <td className={row.ads.netProfit < 0 ? 'text-right table-price negative' : 'text-right table-price'}>
                                        {format.money(row.ads.netProfit)}
                                    </td>
                                </>
                            ) : null}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function AgentsTable({ report, t, format }: PartProps): React.JSX.Element {
    return (
        <section className="section-card table-card">
            <div className="table-toolbar stats-table-head">
                <h3 className="section-title">{t('stAgents')}</h3>
                <p className="field-hint">{t('stAgentsHint')}</p>
            </div>
            {report.agents.length === 0 ? (
                <p className="empty-state">{t('stNoAgents')}</p>
            ) : (
                <div className="table-scroll">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>{t('stName')}</th>
                                <th className="column-right">{t('stConfirmed')}</th>
                                <th className="column-right">{t('stCancelled')}</th>
                                <th className="column-right">{t('stNoAnswer')}</th>
                                <th className="column-right">{t('stConfirmShort')}</th>
                                <th className="column-right">{t('stDelivered')}</th>
                                <th className="column-right">{t('stReturned')}</th>
                                <th className="column-right">{t('stDeliveryShort')}</th>
                                <th className="column-right">{t('stHoursToConfirm')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {report.agents.map((agent) => (
                                <tr key={agent.id}>
                                    <td className="table-price">{agent.name}</td>
                                    <td className="text-right">{format.count(agent.confirmed)}</td>
                                    <td className="text-right">{format.count(agent.cancelled)}</td>
                                    <td className="text-right">{format.count(agent.unansweredCalls)}</td>
                                    <td className="text-right">{format.percent(agent.confirmationRate)}</td>
                                    <td className="text-right">{format.count(agent.delivered)}</td>
                                    <td className="text-right">{format.count(agent.returned)}</td>
                                    <td className="text-right">{format.percent(agent.deliveryRate)}</td>
                                    <td className="text-right">{format.hours(agent.averageHoursToConfirm)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}
