'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ORDER_PENDING_STATUSES,
    type AdminOrder,
    type AdminOrderList,
    type OrderPaymentStatus,
    type OrderSource,
    type OrderStatus,
    type ShippingGeoReference,
    type ShipmentStatus,
    type ShippingQuote,
} from '@repo/types';
import { AdminApiError, adminApi } from '../../lib/admin-api';
import type { Locale, TranslationKey } from '../../lib/i18n';
import { useDashboard } from '../providers/dashboard-provider';

type Translate = (key: TranslationKey) => string;

const STATUS_TABS: Array<OrderStatus | 'ALL'> = [
    'ALL',
    'NEW',
    'NO_ANSWER',
    'POSTPONED',
    'CONFIRMED',
    'SHIPPED',
    'DELIVERED',
    'RETURNED',
    'CANCELLED',
];

const STATUS_KEYS: Record<OrderStatus, TranslationKey> = {
    NEW: 'ordStatusNew',
    NO_ANSWER: 'ordStatusNoAnswer',
    POSTPONED: 'ordStatusPostponed',
    CONFIRMED: 'ordStatusConfirmed',
    SHIPPED: 'ordStatusShipped',
    DELIVERED: 'ordStatusDelivered',
    RETURNED: 'ordStatusReturned',
    CANCELLED: 'ordStatusCancelled',
    COMPLETED: 'ordStatusCompleted',
};

const STATUS_TONE: Record<OrderStatus, string> = {
    NEW: 'info',
    NO_ANSWER: 'warning',
    POSTPONED: 'warning',
    CONFIRMED: 'info',
    SHIPPED: 'info',
    DELIVERED: 'success',
    RETURNED: 'danger',
    CANCELLED: 'muted',
    COMPLETED: 'success',
};

const PAYMENT_KEYS: Record<OrderPaymentStatus, TranslationKey> = {
    UNPAID: 'ordPaymentUnpaid',
    COLLECTED: 'ordPaymentCollected',
    PAID: 'ordPaymentPaid',
};

const PAGE_SIZE = 25;

function apiMessage(caught: unknown, fallback: string): string {
    return caught instanceof AdminApiError ? caught.message : fallback;
}

function localeTag(locale: Locale): string {
    return locale === 'ar' ? 'ar-DZ' : locale;
}

function formatDate(value: string | null, locale: Locale): string {
    return value ? new Date(value).toLocaleString(localeTag(locale), { dateStyle: 'short', timeStyle: 'short' }) : '';
}

function formatMoney(value: number, locale: Locale): string {
    return `${value.toLocaleString(localeTag(locale))} DA`;
}

/** `datetime-local` value one hour from now, as a sensible default call-back time. */
function inOneHour(): string {
    const date = new Date(Date.now() + 60 * 60 * 1000);
    date.setSeconds(0, 0);
    const offset = date.getTimezoneOffset() * 60_000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

/**
 * Other orders from the same phone: open ones suggest a duplicate, returned
 * ones a customer who refuses parcels. Nothing is shown for a first order.
 */
function PhoneHistory({ order, t }: { order: AdminOrder; t: Translate }): React.JSX.Element | null {
    const history = order.phoneHistory;
    if (!history) return null;
    const parts: string[] = [];
    if (history.open > 0) parts.push(`${history.open} ${t('ordPhoneOpen')}`);
    if (history.returned > 0) parts.push(`${history.returned} ${t('ordPhoneReturned')}`);
    if (history.cancelled > 0) parts.push(`${history.cancelled} ${t('ordPhoneCancelled')}`);
    if (history.delivered > 0) parts.push(`${history.delivered} ${t('ordPhoneDelivered')}`);
    if (parts.length === 0) return null;
    const warn = history.open > 0 || history.returned > 0;
    return (
        <span className={warn ? 'order-sub danger' : 'order-sub'} title={t('ordPhoneHistory')}>
            {parts.join(' · ')}
        </span>
    );
}

/** Waiting orders whose stock ran out, or is wanted by other waiting orders. */
function StockWarning({ order, t }: { order: AdminOrder; t: Translate }): React.JSX.Element | null {
    if (!order.stockWarning) return null;
    return (
        <span className={order.stockWarning === 'SHORT' ? 'order-sub danger' : 'order-sub'}>
            {t(order.stockWarning === 'SHORT' ? 'ordStockShort' : 'ordStockShared')}
        </span>
    );
}

function StatusBadge({ status, t }: { status: OrderStatus; t: Translate }): React.JSX.Element {
    return <span className={`badge order-status ${STATUS_TONE[status]}`}>{t(STATUS_KEYS[status])}</span>;
}

const SHIPMENT_TONE: Record<ShipmentStatus, string> = {
    PENDING: 'muted',
    READY: 'info',
    PICKED_UP: 'info',
    IN_TRANSIT: 'info',
    OUT_FOR_DELIVERY: 'info',
    AT_STOP_DESK: 'info',
    DELIVERED: 'success',
    DELIVERY_FAILED: 'warning',
    RETURNING: 'warning',
    RETURNED: 'danger',
    CANCELLED: 'muted',
    UNKNOWN: 'muted',
};

const PRODUCTS_SHOWN = 2;

/** Product lines of an order, "name × qty", the first few then "+n". */
function OrderProducts({ order }: { order: AdminOrder }): React.JSX.Element {
    const lines = order.items.map((item) => `${item.productName} × ${item.quantity}`);
    if (lines.length === 0) return <span>-</span>;
    return (
        <span className="order-products" title={lines.join('\n')}>
            {lines.slice(0, PRODUCTS_SHOWN).map((line, index) => (
                <span key={index} className={index === 0 ? undefined : 'order-sub'}>
                    {line}
                </span>
            ))}
            {lines.length > PRODUCTS_SHOWN ? <span className="order-sub">+{lines.length - PRODUCTS_SHOWN}</span> : null}
        </span>
    );
}

/** Tracking number and the carrier's own status of the parcel. */
function OrderTracking({ order, t }: { order: AdminOrder; t: Translate }): React.JSX.Element {
    if (!order.trackingNumber) {
        if (order.status === 'CONFIRMED') {
            return order.shippingError ? (
                <span className="order-sub danger" title={order.shippingError}>{t('ordCarrierError')}</span>
            ) : (
                <span className="order-sub">{t('ordNotSent')}</span>
            );
        }
        return <span className="order-sub">-</span>;
    }
    const status = order.shipmentStatus ?? 'UNKNOWN';
    return (
        <>
            <span className="table-ref">{order.trackingNumber}</span>
            <span
                className={`badge order-status ${SHIPMENT_TONE[status]}`}
                title={[order.shipmentRawStatus, order.shipmentMessage].filter(Boolean).join(' · ') || undefined}
            >
                {t(`shipSt${status}` as TranslationKey)}
            </span>
        </>
    );
}

export function OrderManager(): React.JSX.Element {
    const { t, locale } = useDashboard();
    const [status, setStatus] = useState<OrderStatus | 'ALL'>('NEW');
    const [source, setSource] = useState<OrderSource | ''>('WEB');
    const [search, setSearch] = useState('');
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(1);
    const [data, setData] = useState<AdminOrderList | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);

    // Search only after typing stops.
    useEffect(() => {
        const timer = window.setTimeout(() => {
            setQuery(search.trim());
            setPage(1);
        }, 300);
        return () => window.clearTimeout(timer);
    }, [search]);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            setData(
                await adminApi.listOrders({
                    status: status === 'ALL' ? undefined : status,
                    source: source || undefined,
                    search: query || undefined,
                    page,
                    limit: PAGE_SIZE,
                }),
            );
        } catch (caught) {
            setError(apiMessage(caught, t('ordLoadError')));
        } finally {
            setLoading(false);
        }
    }, [status, source, query, page, t]);

    useEffect(() => {
        void load();
    }, [load]);

    const totalCount = useMemo(
        () => Object.values(data?.counts ?? {}).reduce((sum, count) => sum + (count ?? 0), 0),
        [data],
    );
    const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

    return (
        <>
            <header className="page-heading toolbar">
                <div>
                    <h2 className="page-title">{t('ordTitle')}</h2>
                    <p className="page-subtitle">{t('ordSubtitle')}</p>
                </div>
                <div className="toolbar-actions">
                    <button type="button" className="button secondary small" onClick={() => void load()} disabled={loading}>
                        {t('refresh')}
                    </button>
                </div>
            </header>

            <div className="order-tabs" role="tablist" aria-label={t('status')}>
                {STATUS_TABS.map((tab) => {
                    const count = tab === 'ALL' ? totalCount : (data?.counts[tab] ?? 0);
                    return (
                        <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={status === tab}
                            className={status === tab ? 'order-tab active' : 'order-tab'}
                            onClick={() => {
                                setStatus(tab);
                                setPage(1);
                            }}
                        >
                            {tab === 'ALL' ? t('ordAll') : t(STATUS_KEYS[tab])}
                            <span className="order-tab-count">{count}</span>
                        </button>
                    );
                })}
            </div>

            <section className="section-card table-card" aria-label={t('ordTitle')}>
                <div className="table-toolbar">
                    <input
                        className="field-input search-input"
                        type="search"
                        value={search}
                        placeholder={t('ordSearch')}
                        aria-label={t('ordSearch')}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                    <select
                        className="field-input filter-select"
                        value={source}
                        aria-label={t('ordSource')}
                        onChange={(event) => {
                            setSource(event.target.value as OrderSource | '');
                            setPage(1);
                        }}
                    >
                        <option value="WEB">{t('ordSourceWeb')}</option>
                        <option value="POS">{t('ordSourcePos')}</option>
                        <option value="">{t('ordSourceAll')}</option>
                    </select>
                </div>

                {error ? (
                    <div className="empty-state">
                        <p className="state-text">{error}</p>
                        <button type="button" className="button secondary small" onClick={() => void load()}>
                            {t('retry')}
                        </button>
                    </div>
                ) : loading && !data ? (
                    <div className="center-state">
                        <span className="state-spinner" aria-hidden="true" />
                    </div>
                ) : !data || data.items.length === 0 ? (
                    <div className="empty-state">
                        <p className="state-text">{t('ordEmpty')}</p>
                    </div>
                ) : (
                    <div className="table-scroll">
                        <table className="data-table order-table">
                            <thead>
                                <tr>
                                    <th>{t('ordOrder')}</th>
                                    <th>{t('ordCustomer')}</th>
                                    <th>{t('ordProducts')}</th>
                                    <th>{t('ordDestination')}</th>
                                    <th>{t('ordDelivery')}</th>
                                    <th>{t('ordTracking')}</th>
                                    <th className="text-right">{t('ordTotal')}</th>
                                    <th>{t('status')}</th>
                                    <th>
                                        <span className="sr-only">{t('ordLabel')}</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.items.map((order) => (
                                    <tr
                                        key={order.id}
                                        className={selectedId === order.id ? 'order-row selected' : 'order-row'}
                                        onClick={() => setSelectedId(order.id)}
                                        tabIndex={0}
                                        onKeyDown={(event) => {
                                            if (event.key === 'Enter') setSelectedId(order.id);
                                        }}
                                    >
                                        <td>
                                            <span className="table-ref">{order.orderNumber}</span>
                                            <span className="order-sub">{formatDate(order.createdAt, locale)}</span>
                                        </td>
                                        <td>
                                            {order.customerName ?? '-'}
                                            <span className="order-sub">{order.customerPhone ?? ''}</span>
                                            <PhoneHistory order={order} t={t} />
                                        </td>
                                        <td>
                                            <OrderProducts order={order} />
                                        </td>
                                        <td>
                                            {order.communeName ?? '-'}
                                            <span className="order-sub">{order.wilayaName ?? ''}</span>
                                        </td>
                                        <td>
                                            {order.shippingCarrierName ?? '-'}
                                            <span className="order-sub">
                                                {order.deliveryType === 'STOP_DESK'
                                                    ? t('ordStopDesk')
                                                    : order.deliveryType === 'HOME'
                                                      ? t('ordHome')
                                                      : ''}
                                            </span>
                                        </td>
                                        <td>
                                            <OrderTracking order={order} t={t} />
                                        </td>
                                        <td className="table-price text-right">{formatMoney(order.total, locale)}</td>
                                        <td>
                                            <StatusBadge status={order.status} t={t} />
                                            <StockWarning order={order} t={t} />
                                            {order.status === 'POSTPONED' && order.postponedUntil ? (
                                                <span className="order-sub">{formatDate(order.postponedUntil, locale)}</span>
                                            ) : order.callAttempts > 0 && ORDER_PENDING_STATUSES.includes(order.status) ? (
                                                <span className="order-sub">
                                                    {order.callAttempts} {t('ordCalls')}
                                                </span>
                                            ) : order.shippingError ? (
                                                <span className="order-sub danger">{t('ordCarrierError')}</span>
                                            ) : order.paymentStatus !== 'UNPAID' ? (
                                                <span className="order-sub">{t(PAYMENT_KEYS[order.paymentStatus])}</span>
                                            ) : null}
                                        </td>
                                        <td>
                                            {order.trackingNumber && order.shipmentStatus !== 'CANCELLED' ? (
                                                <a
                                                    className="button secondary small"
                                                    href={adminApi.orderLabelUrl(order.id)}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    title={`${t('ordPrintLabel')} · ${order.trackingNumber}`}
                                                    // Opening the label must not also open the order drawer.
                                                    onClick={(event) => event.stopPropagation()}
                                                    onKeyDown={(event) => event.stopPropagation()}
                                                >
                                                    {t('ordPrintLabel')}
                                                </a>
                                            ) : null}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {data && data.total > data.limit ? (
                    <div className="order-pager">
                        <button type="button" className="button secondary small" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                            {t('ordPrevious')}
                        </button>
                        <span className="ship-meta">
                            {page} / {pages}
                        </span>
                        <button type="button" className="button secondary small" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                            {t('ordNext')}
                        </button>
                    </div>
                ) : null}
            </section>

            {selectedId ? (
                <OrderDetail
                    orderId={selectedId}
                    onClose={() => setSelectedId(null)}
                    onChanged={() => void load()}
                />
            ) : null}
        </>
    );
}

type ActionForm = 'noAnswer' | 'postpone' | 'cancel' | 'return' | 'deliver' | 'note' | 'edit' | null;

interface OrderDetailProps {
    orderId: string;
    onClose: () => void;
    onChanged: () => void;
}

function OrderDetail({ orderId, onClose, onChanged }: OrderDetailProps): React.JSX.Element {
    const { t, locale } = useDashboard();
    const [order, setOrder] = useState<AdminOrder | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [form, setForm] = useState<ActionForm>(null);
    const [text, setText] = useState('');
    const [when, setWhen] = useState(inOneHour());

    const load = useCallback(async () => {
        setError(null);
        try {
            setOrder(await adminApi.getOrder(orderId));
        } catch (caught) {
            setError(apiMessage(caught, t('ordLoadError')));
        }
    }, [orderId, t]);

    useEffect(() => {
        setOrder(null);
        setForm(null);
        void load();
    }, [load]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const run = async (name: string, action: () => Promise<AdminOrder>) => {
        setBusy(name);
        setError(null);
        try {
            setOrder(await action());
            setForm(null);
            setText('');
            onChanged();
        } catch (caught) {
            setError(apiMessage(caught, t('shipActionError')));
            // The action may have half-succeeded (e.g. confirmed, carrier refused).
            void load();
        } finally {
            setBusy(null);
        }
    };

    const openForm = (next: ActionForm) => {
        setForm(form === next ? null : next);
        setText('');
        setWhen(inOneHour());
    };

    if (!order) {
        return (
            <aside className="order-drawer" aria-label={t('ordDetail')}>
                <div className="order-drawer-head">
                    <h3 className="section-title">{t('ordDetail')}</h3>
                    <button type="button" className="button secondary small" onClick={onClose}>
                        {t('close')}
                    </button>
                </div>
                {error ? <p className="notice error">{error}</p> : <span className="state-spinner" aria-hidden="true" />}
            </aside>
        );
    }

    const pending = ORDER_PENDING_STATUSES.includes(order.status);
    const isWeb = order.source === 'WEB';
    const canShip = order.status === 'CONFIRMED' && (!order.trackingNumber || order.shipmentStatus === 'CANCELLED');
    const withCarrier = ['CONFIRMED', 'SHIPPED', 'DELIVERED'].includes(order.status) && !!order.shipmentId;

    return (
        <aside className="order-drawer" aria-label={t('ordDetail')}>
            <div className="order-drawer-head">
                <div>
                    <h3 className="section-title">{order.orderNumber}</h3>
                    <div className="ship-badges">
                        <StatusBadge status={order.status} t={t} />
                        <StockWarning order={order} t={t} />
                        {isWeb ? (
                            <span className={`badge order-status ${order.paymentStatus === 'UNPAID' ? 'muted' : 'success'}`}>
                                {t(PAYMENT_KEYS[order.paymentStatus])}
                            </span>
                        ) : null}
                        <span className="ship-meta">{formatDate(order.createdAt, locale)}</span>
                    </div>
                </div>
                <button type="button" className="button secondary small" onClick={onClose}>
                    {t('close')}
                </button>
            </div>

            {error ? (
                <p className="notice error" role="alert">
                    {error}
                </p>
            ) : null}
            {order.shippingError ? (
                <p className="notice error" role="alert">
                    <strong className="notice-title">{t('ordCarrierError')}</strong> {order.shippingError}
                </p>
            ) : null}

            {isWeb ? (
                <div className="order-actions">
                    {pending ? (
                        <>
                            <button type="button" className="button primary small" disabled={busy !== null} onClick={() => void run('confirm', () => adminApi.confirmOrder(order.id))}>
                                {busy === 'confirm' ? t('ordConfirming') : t('ordConfirm')}
                            </button>
                            <button type="button" className="button secondary small" disabled={busy !== null} onClick={() => openForm('noAnswer')}>
                                {t('ordNoAnswer')}
                            </button>
                            <button type="button" className="button secondary small" disabled={busy !== null} onClick={() => openForm('postpone')}>
                                {t('ordPostpone')}
                            </button>
                            <button type="button" className="button secondary small" disabled={busy !== null} onClick={() => openForm('edit')}>
                                {t('ordEdit')}
                            </button>
                        </>
                    ) : null}
                    {canShip ? (
                        <button type="button" className="button primary small" disabled={busy !== null} onClick={() => void run('ship', () => adminApi.shipOrder(order.id))}>
                            {busy === 'ship' ? t('ordSending') : t('ordSendToCarrier')}
                        </button>
                    ) : null}
                    {withCarrier ? (
                        <>
                            <button type="button" className="button secondary small" disabled={busy !== null} onClick={() => void run('refresh', () => adminApi.refreshOrder(order.id))}>
                                {busy === 'refresh' ? t('ordRefreshing') : t('ordRefreshTracking')}
                            </button>
                            {order.trackingNumber ? (
                                <a className="button secondary small" href={adminApi.orderLabelUrl(order.id)} target="_blank" rel="noreferrer">
                                    {t('ordLabel')}
                                </a>
                            ) : null}
                        </>
                    ) : null}
                    {order.status === 'CONFIRMED' || order.status === 'SHIPPED' ? (
                        <button type="button" className="button secondary small" disabled={busy !== null} onClick={() => openForm('deliver')}>
                            {t('ordMarkDelivered')}
                        </button>
                    ) : null}
                    {['CONFIRMED', 'SHIPPED', 'DELIVERED'].includes(order.status) ? (
                        <button type="button" className="button secondary small" disabled={busy !== null} onClick={() => openForm('return')}>
                            {t('ordMarkReturned')}
                        </button>
                    ) : null}
                    {pending || order.status === 'CONFIRMED' ? (
                        <button type="button" className="button danger small" disabled={busy !== null} onClick={() => openForm('cancel')}>
                            {t('ordCancelOrder')}
                        </button>
                    ) : null}
                    <button type="button" className="button secondary small" disabled={busy !== null} onClick={() => openForm('note')}>
                        {t('ordAddNote')}
                    </button>
                </div>
            ) : null}

            {form && form !== 'edit' ? (
                <div className="order-form">
                    {form === 'postpone' ? (
                        <div className="field">
                            <label className="field-label" htmlFor="order-postpone">
                                {t('ordCallBackAt')}
                            </label>
                            <input id="order-postpone" className="field-input" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
                        </div>
                    ) : null}
                    <div className="field">
                        <label className="field-label" htmlFor="order-text">
                            {form === 'cancel' ? t('ordCancelReason') : form === 'note' ? t('ordNote') : `${t('ordNote')} (${t('shipOptional')})`}
                        </label>
                        <textarea id="order-text" className="field-input" rows={2} value={text} onChange={(event) => setText(event.target.value)} />
                    </div>
                    {form === 'cancel' && order.status === 'CONFIRMED' ? <p className="field-hint">{t('ordCancelConfirmedHint')}</p> : null}
                    {form === 'return' ? <p className="field-hint">{t('ordReturnHint')}</p> : null}
                    <div className="toolbar-actions">
                        <button
                            type="button"
                            className={form === 'cancel' ? 'button danger small' : 'button primary small'}
                            disabled={busy !== null || ((form === 'cancel' || form === 'note') && !text.trim()) || (form === 'postpone' && !when)}
                            onClick={() => {
                                const note = text.trim();
                                if (form === 'noAnswer') void run('form', () => adminApi.orderNoAnswer(order.id, note));
                                if (form === 'postpone') void run('form', () => adminApi.postponeOrder(order.id, new Date(when).toISOString(), note));
                                if (form === 'cancel') void run('form', () => adminApi.cancelOrder(order.id, note));
                                if (form === 'return') void run('form', () => adminApi.returnOrder(order.id, note));
                                if (form === 'deliver') void run('form', () => adminApi.deliverOrder(order.id, note));
                                if (form === 'note') void run('form', () => adminApi.addOrderNote(order.id, note));
                            }}
                        >
                            {busy === 'form' ? t('saving') : t('ordApply')}
                        </button>
                        <button type="button" className="button secondary small" onClick={() => setForm(null)}>
                            {t('cancel')}
                        </button>
                    </div>
                </div>
            ) : null}

            {form === 'edit' ? (
                <OrderEditForm
                    order={order}
                    busy={busy !== null}
                    onCancel={() => setForm(null)}
                    onSave={(payload) => void run('edit', () => adminApi.editOrder(order.id, payload))}
                />
            ) : null}

            <div className="order-grid">
                <section className="order-block">
                    <h4 className="order-block-title">{t('ordCustomer')}</h4>
                    <p>{order.customerName ?? '-'}</p>
                    {order.customerPhone ? (
                        <p>
                            <a href={`tel:${order.customerPhone}`}>{order.customerPhone}</a>
                        </p>
                    ) : null}
                    <PhoneHistory order={order} t={t} />
                    <p className="ship-meta">
                        {[order.communeName, order.wilayaName].filter(Boolean).join(', ')}
                    </p>
                    {order.userId ? <p className="ship-meta">{t('ordHasAccount')}</p> : null}
                    {order.notes ? <p className="order-notes">{order.notes}</p> : null}
                </section>

                {isWeb ? (
                    <section className="order-block">
                        <h4 className="order-block-title">{t('ordDelivery')}</h4>
                        <p>
                            {order.shippingCarrierName ?? '-'} ·{' '}
                            {order.deliveryType === 'STOP_DESK' ? t('ordStopDesk') : t('ordHome')}
                        </p>
                        {order.stopDeskName ? <p className="ship-meta">{order.stopDeskName}</p> : null}
                        {order.trackingNumber ? (
                            <p>
                                {t('ordTracking')}: <strong>{order.trackingNumber}</strong>
                            </p>
                        ) : null}
                        {order.shipmentRawStatus ? (
                            <p className="ship-meta">
                                {t('ordCarrierStatus')}: {order.shipmentRawStatus}
                                {order.shipmentMessage ? ` · ${order.shipmentMessage}` : ''}
                            </p>
                        ) : null}
                        {order.status === 'POSTPONED' && order.postponedUntil ? (
                            <p className="ship-meta">
                                {t('ordCallBackAt')}: {formatDate(order.postponedUntil, locale)}
                            </p>
                        ) : null}
                        {order.callAttempts > 0 ? (
                            <p className="ship-meta">
                                {order.callAttempts} {t('ordCalls')}
                            </p>
                        ) : null}
                        {order.cancelReason ? (
                            <p className="ship-meta">
                                {t('ordCancelReason')}: {order.cancelReason}
                            </p>
                        ) : null}
                        <p className="ship-meta">
                            {order.stockState === 'DEDUCTED'
                                ? t('ordStockOut')
                                : order.stockState === 'RESTORED'
                                  ? t('ordStockRestored')
                                  : t('ordStockIn')}
                        </p>
                    </section>
                ) : null}
            </div>

            <div className="table-scroll">
                <table className="data-table">
                    <thead>
                        <tr>
                            <th>{t('ordProduct')}</th>
                            <th className="text-right">{t('ordQuantity')}</th>
                            <th className="text-right">{t('ordTotal')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {order.items.map((item) => (
                            <tr key={item.id}>
                                <td>
                                    {item.productName}
                                    <span className="order-sub">
                                        {item.sku}
                                        {item.offerName ? ` · ${item.offerName}` : ''}
                                    </span>
                                </td>
                                <td className="text-right">{item.quantity}</td>
                                <td className="table-price text-right">{formatMoney(item.lineTotal, locale)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <dl className="order-totals">
                <dt>{t('ordSubtotal')}</dt>
                <dd>{formatMoney(order.subtotal, locale)}</dd>
                {order.discount > 0 ? (
                    <>
                        <dt>{t('ordDiscount')}</dt>
                        <dd>-{formatMoney(order.discount, locale)}</dd>
                    </>
                ) : null}
                <dt>{t('ordShipping')}</dt>
                <dd>{order.freeShipping ? t('ordFree') : formatMoney(order.shippingCost, locale)}</dd>
                <dt className="order-total">{t('ordTotal')}</dt>
                <dd className="order-total">{formatMoney(order.total, locale)}</dd>
                {order.carrierFee !== null ? (
                    <>
                        <dt className="ship-meta">{t('ordCarrierFee')}</dt>
                        <dd className="ship-meta">{formatMoney(order.carrierFee, locale)}</dd>
                    </>
                ) : null}
            </dl>

            <section>
                <h4 className="order-block-title">{t('ordHistory')}</h4>
                <ol className="order-timeline">
                    {[...(order.events ?? [])].reverse().map((event) => (
                        <li key={event.id}>
                            <span className="order-timeline-when">{formatDate(event.createdAt, locale)}</span>
                            <span className="order-timeline-what">
                                {event.toStatus && event.type === 'STATUS' ? <StatusBadge status={event.toStatus} t={t} /> : null}{' '}
                                {event.message}
                            </span>
                            <span className="order-timeline-who">
                                {event.actorName ??
                                    (event.actorType === 'CARRIER'
                                        ? order.shippingCarrierName ?? t('ordActorCarrier')
                                        : event.actorType === 'CUSTOMER'
                                          ? t('ordActorCustomer')
                                          : t('ordActorSystem'))}
                            </span>
                        </li>
                    ))}
                </ol>
            </section>
        </aside>
    );
}

interface OrderEditFormProps {
    order: AdminOrder;
    busy: boolean;
    onCancel: () => void;
    onSave: (payload: Parameters<typeof adminApi.editOrder>[1]) => void;
}

/** Corrections during the call; changing the destination or company re-prices delivery. */
function OrderEditForm({ order, busy, onCancel, onSave }: OrderEditFormProps): React.JSX.Element {
    const { t, locale } = useDashboard();
    const [geo, setGeo] = useState<ShippingGeoReference | null>(null);
    const [firstName, setFirstName] = useState(order.customerFirstName ?? '');
    const [lastName, setLastName] = useState(order.customerLastName ?? '');
    const [phone, setPhone] = useState(order.customerPhone ?? '');
    const [wilayaCode, setWilayaCode] = useState(order.wilayaCode ?? '');
    const [communeCode, setCommuneCode] = useState(order.communeCode ?? '');
    const [notes, setNotes] = useState(order.notes ?? '');
    const [quotes, setQuotes] = useState<ShippingQuote[] | null>(null);
    const [choice, setChoice] = useState(`${order.shippingCarrierCode ?? ''}:${order.deliveryType ?? ''}`);
    const [stopDeskId, setStopDeskId] = useState(order.stopDeskId ?? '');

    useEffect(() => {
        void adminApi.shippingGeography().then(setGeo).catch(() => setGeo(null));
    }, []);

    useEffect(() => {
        if (!wilayaCode || !communeCode) return;
        let cancelled = false;
        setQuotes(null);
        void adminApi
            .shippingQuote({ wilayaCode, communeCode })
            .then((result) => {
                if (!cancelled) setQuotes(result.quotes);
            })
            .catch(() => {
                if (!cancelled) setQuotes([]);
            });
        return () => {
            cancelled = true;
        };
    }, [wilayaCode, communeCode]);

    const name = (entry: { name_fr: string; name_ar: string }) =>
        locale === 'ar' ? entry.name_ar || entry.name_fr : entry.name_fr || entry.name_ar;
    const communes = geo?.communes.filter((commune) => commune.wilaya_code === wilayaCode) ?? [];
    const selectedQuote = quotes?.find((quote) => `${quote.carrierCode}:${quote.deliveryType}` === choice) ?? null;

    const save = () => {
        const wilaya = geo?.wilayas.find((entry) => entry.code === wilayaCode);
        const commune = geo?.communes.find((entry) => entry.code === communeCode);
        onSave({
            customerFirstName: firstName.trim() || undefined,
            customerLastName: lastName.trim() || undefined,
            customerPhone: phone.trim() || undefined,
            wilayaCode: wilayaCode || undefined,
            wilayaName: wilaya ? name(wilaya) : undefined,
            communeCode: communeCode || undefined,
            communeName: commune ? name(commune) : undefined,
            notes,
            shipping: selectedQuote
                ? {
                      carrierCode: selectedQuote.carrierCode,
                      deliveryType: selectedQuote.deliveryType,
                      stopDeskId: selectedQuote.deliveryType === 'STOP_DESK' ? stopDeskId || null : null,
                  }
                : undefined,
        });
    };

    return (
        <div className="order-form">
            <div className="field-grid">
                <div className="field">
                    <label className="field-label" htmlFor="edit-first">{t('ordFirstName')}</label>
                    <input id="edit-first" className="field-input" value={firstName} onChange={(event) => setFirstName(event.target.value)} />
                </div>
                <div className="field">
                    <label className="field-label" htmlFor="edit-last">{t('ordLastName')}</label>
                    <input id="edit-last" className="field-input" value={lastName} onChange={(event) => setLastName(event.target.value)} />
                </div>
                <div className="field">
                    <label className="field-label" htmlFor="edit-phone">{t('phoneNumber')}</label>
                    <input id="edit-phone" className="field-input" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
                </div>
                <div className="field">
                    <label className="field-label" htmlFor="edit-wilaya">{t('shipWilaya')}</label>
                    <select
                        id="edit-wilaya"
                        className="field-input"
                        value={wilayaCode}
                        onChange={(event) => {
                            setWilayaCode(event.target.value);
                            setCommuneCode('');
                        }}
                    >
                        <option value="">{t('shipSelectWilaya')}</option>
                        {geo?.wilayas.map((wilaya) => (
                            <option key={wilaya.code} value={wilaya.code}>
                                {wilaya.code} - {name(wilaya)}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="field">
                    <label className="field-label" htmlFor="edit-commune">{t('shipCommune')}</label>
                    <select id="edit-commune" className="field-input" value={communeCode} onChange={(event) => setCommuneCode(event.target.value)}>
                        <option value="">{t('shipSelectCommune')}</option>
                        {communes.map((commune) => (
                            <option key={commune.code} value={commune.code}>
                                {name(commune)}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="field">
                    <label className="field-label" htmlFor="edit-delivery">{t('ordDelivery')}</label>
                    <select id="edit-delivery" className="field-input" value={choice} disabled={!quotes} onChange={(event) => setChoice(event.target.value)}>
                        {!selectedQuote ? <option value={choice}>{order.shippingCarrierName ?? '-'}</option> : null}
                        {quotes?.map((quote) => (
                            <option key={`${quote.carrierCode}:${quote.deliveryType}`} value={`${quote.carrierCode}:${quote.deliveryType}`}>
                                {quote.carrierName} · {quote.deliveryType === 'HOME' ? t('ordHome') : t('ordStopDesk')} · {formatMoney(quote.price, locale)}
                            </option>
                        ))}
                    </select>
                </div>
                {selectedQuote?.deliveryType === 'STOP_DESK' ? (
                    <div className="field">
                        <label className="field-label" htmlFor="edit-desk">{t('shipStopDesks')}</label>
                        <select id="edit-desk" className="field-input" value={stopDeskId} onChange={(event) => setStopDeskId(event.target.value)}>
                            <option value="">{t('ordSelectAgency')}</option>
                            {selectedQuote.stopDesks.map((desk) => (
                                <option key={desk.id} value={desk.id}>
                                    {desk.name.trim()}
                                </option>
                            ))}
                        </select>
                    </div>
                ) : null}
            </div>
            <div className="field">
                <label className="field-label" htmlFor="edit-notes">{t('ordNote')}</label>
                <textarea id="edit-notes" className="field-input" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </div>
            <p className="field-hint">{t('ordEditHint')}</p>
            <div className="toolbar-actions">
                <button
                    type="button"
                    className="button primary small"
                    disabled={busy || (selectedQuote?.deliveryType === 'STOP_DESK' && !stopDeskId)}
                    onClick={save}
                >
                    {busy ? t('saving') : t('save')}
                </button>
                <button type="button" className="button secondary small" onClick={onCancel}>
                    {t('cancel')}
                </button>
            </div>
        </div>
    );
}
