'use client';

import { useCallback, useEffect, useState } from 'react';
import {
    AdminRole,
    PURCHASE_TRIGGERS,
    TRACKING_EVENT_STATUSES,
    TRACKING_EVENTS,
    TRACKING_PLATFORMS,
    type AdminTrackingEventList,
    type AdminTrackingPixel,
    type PurchaseTrigger,
    type TrackingEventName,
    type TrackingEventStatus,
    type TrackingPixelPayload,
    type TrackingPlatform,
    type TrackingTestResult,
} from '@repo/types';
import { AdminApiError, adminApi } from '../../lib/admin-api';
import type { Locale, TranslationKey } from '../../lib/i18n';
import { useAuth } from '../providers/auth-provider';
import { useDashboard } from '../providers/dashboard-provider';

type Translate = (key: TranslationKey) => string;

const PLATFORM_LABEL: Record<TrackingPlatform, string> = {
    META: 'Meta (Facebook / Instagram)',
    TIKTOK: 'TikTok',
    GOOGLE: 'Google (Ads / GA4)',
};

const EVENT_KEY: Record<TrackingEventName, TranslationKey> = {
    PageView: 'pxEvPageView',
    ViewContent: 'pxEvViewContent',
    Search: 'pxEvSearch',
    AddToCart: 'pxEvAddToCart',
    InitiateCheckout: 'pxEvInitiateCheckout',
    Lead: 'pxEvLead',
    Purchase: 'pxEvPurchase',
    CompleteRegistration: 'pxEvCompleteRegistration',
};

const TRIGGER_KEY: Record<PurchaseTrigger, TranslationKey> = {
    PLACED: 'pxTriggerPlaced',
    CONFIRMED: 'pxTriggerConfirmed',
    DELIVERED: 'pxTriggerDelivered',
};

const STATUS_KEY: Record<TrackingEventStatus, TranslationKey> = {
    PENDING: 'pxStatusPending',
    SENT: 'pxStatusSent',
    FAILED: 'pxStatusFailed',
    SKIPPED: 'pxStatusSkipped',
};

const STATUS_TONE: Record<TrackingEventStatus, string> = {
    PENDING: 'info',
    SENT: 'success',
    FAILED: 'danger',
    SKIPPED: 'muted',
};

function apiMessage(caught: unknown, fallback: string): string {
    return caught instanceof AdminApiError ? caught.message : fallback;
}

function formatDate(value: string | null, locale: Locale): string {
    return value ? new Date(value).toLocaleString(locale === 'ar' ? 'ar-DZ' : locale) : '';
}

interface PixelForm {
    platform: TrackingPlatform;
    name: string;
    pixelId: string;
    enabled: boolean;
    browserEnabled: boolean;
    serverEnabled: boolean;
    /** Empty keeps the saved token. */
    accessToken: string;
    removeToken: boolean;
    testEventCode: string;
    events: TrackingEventName[];
    purchaseTrigger: PurchaseTrigger;
    measurementId: string;
    enhancedConversions: boolean;
    labels: Partial<Record<TrackingEventName, string>>;
}

function emptyForm(platform: TrackingPlatform): PixelForm {
    return {
        platform,
        name: '',
        pixelId: '',
        enabled: true,
        browserEnabled: true,
        serverEnabled: platform !== 'GOOGLE',
        accessToken: '',
        removeToken: false,
        testEventCode: '',
        events: [...TRACKING_EVENTS],
        purchaseTrigger: 'PLACED',
        measurementId: '',
        enhancedConversions: true,
        labels: {},
    };
}

function formFromPixel(pixel: AdminTrackingPixel): PixelForm {
    return {
        platform: pixel.platform,
        name: pixel.name,
        pixelId: pixel.pixelId,
        enabled: pixel.enabled,
        browserEnabled: pixel.browserEnabled,
        serverEnabled: pixel.serverEnabled,
        accessToken: '',
        removeToken: false,
        testEventCode: pixel.testEventCode ?? '',
        events: pixel.events,
        purchaseTrigger: pixel.purchaseTrigger,
        measurementId: pixel.settings.measurementId ?? '',
        enhancedConversions: pixel.settings.enhancedConversions ?? false,
        labels: pixel.settings.conversionLabels ?? {},
    };
}

function payloadOf(form: PixelForm): TrackingPixelPayload {
    return {
        platform: form.platform,
        name: form.name.trim(),
        pixelId: form.pixelId.trim(),
        enabled: form.enabled,
        browserEnabled: form.browserEnabled,
        serverEnabled: form.serverEnabled,
        ...(form.removeToken ? { accessToken: '' } : form.accessToken.trim() ? { accessToken: form.accessToken.trim() } : {}),
        testEventCode: form.testEventCode.trim() || null,
        events: form.events,
        purchaseTrigger: form.purchaseTrigger,
        settings:
            form.platform === 'GOOGLE'
                ? {
                    measurementId: form.measurementId.trim() || undefined,
                    enhancedConversions: form.enhancedConversions,
                    conversionLabels: form.labels,
                }
                : {},
    };
}

export function TrackingManager(): React.JSX.Element {
    const { admin } = useAuth();
    const { t, locale } = useDashboard();
    const canManage = admin?.role === AdminRole.SYSTEM || admin?.role === AdminRole.MANAGER;

    const [pixels, setPixels] = useState<AdminTrackingPixel[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [adding, setAdding] = useState<TrackingPlatform | null>(null);
    const [logVersion, setLogVersion] = useState(0);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            setPixels(await adminApi.listTrackingPixels());
        } catch (caught) {
            setLoadError(apiMessage(caught, t('pxLoadError')));
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        if (canManage) void load();
        else setLoading(false);
    }, [load, canManage]);

    if (!canManage) {
        return (
            <>
                <header className="page-heading">
                    <h2 className="page-title">{t('pxTitle')}</h2>
                </header>
                <div className="notice info" role="note">
                    {t('pxManagersOnly')}
                </div>
            </>
        );
    }

    const replace = (updated: AdminTrackingPixel) =>
        setPixels((current) => current.map((pixel) => (pixel.id === updated.id ? updated : pixel)));

    return (
        <>
            <header className="page-heading toolbar">
                <div>
                    <h2 className="page-title">{t('pxTitle')}</h2>
                    <p className="page-subtitle">{t('pxSubtitle')}</p>
                </div>
                <div className="toolbar-actions">
                    {TRACKING_PLATFORMS.map((platform) => (
                        <button
                            key={platform}
                            type="button"
                            className="button secondary small"
                            onClick={() => setAdding(platform)}
                        >
                            + {PLATFORM_LABEL[platform]}
                        </button>
                    ))}
                </div>
            </header>

            <div className="notice info" role="note">
                <span>{t('pxHowItWorks')}</span>
            </div>

            {adding ? (
                <PixelCard
                    key={`new-${adding}`}
                    pixel={null}
                    platform={adding}
                    onSaved={(created) => {
                        setPixels((current) => [...current, created]);
                        setAdding(null);
                    }}
                    onCancel={() => setAdding(null)}
                    onRemoved={() => undefined}
                    onActivity={() => setLogVersion((value) => value + 1)}
                />
            ) : null}

            {loading ? (
                <div className="center-state">
                    <span className="state-spinner" aria-hidden="true" />
                </div>
            ) : loadError ? (
                <div className="empty-state">
                    <p className="state-text">{loadError}</p>
                    <button type="button" className="button secondary small" onClick={() => void load()}>
                        {t('retry')}
                    </button>
                </div>
            ) : pixels.length === 0 && !adding ? (
                <div className="empty-state">
                    <p className="state-text">{t('pxEmpty')}</p>
                </div>
            ) : (
                pixels.map((pixel) => (
                    <PixelCard
                        key={pixel.id}
                        pixel={pixel}
                        platform={pixel.platform}
                        onSaved={replace}
                        onCancel={() => undefined}
                        onRemoved={() => setPixels((current) => current.filter((item) => item.id !== pixel.id))}
                        onActivity={() => setLogVersion((value) => value + 1)}
                    />
                ))
            )}

            {pixels.length > 0 ? <EventLog pixels={pixels} t={t} locale={locale} version={logVersion} /> : null}
        </>
    );
}

interface PixelCardProps {
    pixel: AdminTrackingPixel | null;
    platform: TrackingPlatform;
    onSaved: (pixel: AdminTrackingPixel) => void;
    onCancel: () => void;
    onRemoved: () => void;
    onActivity: () => void;
}

function PixelCard({ pixel, platform, onSaved, onCancel, onRemoved, onActivity }: PixelCardProps): React.JSX.Element {
    const { t, locale } = useDashboard();
    const [open, setOpen] = useState(!pixel);
    const [form, setForm] = useState<PixelForm>(() => (pixel ? formFromPixel(pixel) : emptyForm(platform)));
    const [busy, setBusy] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [testEvent, setTestEvent] = useState<TrackingEventName>('Purchase');
    const [testResult, setTestResult] = useState<TrackingTestResult | null>(null);

    const id = pixel?.id ?? `new-${platform}`;
    const set = <K extends keyof PixelForm>(key: K, value: PixelForm[K]) =>
        setForm((current) => ({ ...current, [key]: value }));

    const run = async (name: string, action: () => Promise<string | null>) => {
        setBusy(name);
        setError(null);
        setNotice(null);
        try {
            setNotice(await action());
        } catch (caught) {
            setError(apiMessage(caught, t('pxActionError')));
        } finally {
            setBusy(null);
        }
    };

    const save = () =>
        run('save', async () => {
            const payload = payloadOf(form);
            const saved = pixel
                ? await adminApi.updateTrackingPixel(pixel.id, payload)
                : await adminApi.createTrackingPixel(payload);
            onSaved(saved);
            setForm(formFromPixel(saved));
            return t('pxSaved');
        });

    const toggle = () =>
        run('toggle', async () => {
            if (!pixel) return null;
            const saved = await adminApi.updateTrackingPixel(pixel.id, {
                ...payloadOf(formFromPixel(pixel)),
                enabled: !pixel.enabled,
            });
            onSaved(saved);
            setForm(formFromPixel(saved));
            return null;
        });

    const test = () =>
        run('test', async () => {
            if (!pixel) return null;
            setTestResult(null);
            const result = await adminApi.testTrackingPixel(pixel.id, testEvent);
            setTestResult(result);
            onActivity();
            return null;
        });

    const remove = () => {
        if (!pixel || !window.confirm(t('pxRemoveConfirm'))) return;
        void run('remove', async () => {
            await adminApi.removeTrackingPixel(pixel.id);
            onRemoved();
            return null;
        });
    };

    const toggleEvent = (name: TrackingEventName, checked: boolean) =>
        set('events', checked ? [...new Set([...form.events, name])] : form.events.filter((item) => item !== name));

    const isGoogle = platform === 'GOOGLE';
    const isAdsTag = form.pixelId.trim().toUpperCase().startsWith('AW-');
    const tokenLabel = isGoogle ? t('pxGaSecret') : t('pxAccessToken');
    const tokenHelp = platform === 'META' ? t('pxTokenHelpMeta') : platform === 'TIKTOK' ? t('pxTokenHelpTiktok') : t('pxTokenHelpGoogle');
    const idHelp = platform === 'META' ? t('pxIdHelpMeta') : platform === 'TIKTOK' ? t('pxIdHelpTiktok') : t('pxIdHelpGoogle');
    const titleId = `pixel-${id}-title`;

    return (
        <section className="section-card ship-card" aria-labelledby={titleId}>
            <div className="ship-card-head">
                <div className="ship-card-title">
                    <h3 className="section-title" id={titleId}>
                        {pixel ? pixel.name : `${t('pxNew')} · ${PLATFORM_LABEL[platform]}`}
                    </h3>
                    {pixel ? (
                        <div className="ship-badges">
                            <span className="badge inactive">{PLATFORM_LABEL[pixel.platform]}</span>
                            <span className={pixel.enabled ? 'badge active' : 'badge inactive'}>
                                {pixel.enabled ? t('pxOn') : t('pxOff')}
                            </span>
                            <span className="ship-meta">{pixel.pixelId}</span>
                            <span className="ship-meta">
                                {[pixel.browserEnabled ? t('pxBrowser') : null, pixel.serverEnabled ? t('pxServer') : null]
                                    .filter(Boolean)
                                    .join(' + ') || t('pxNothingSent')}
                            </span>
                            {pixel.testEventCode ? <span className="badge order-status warning">{t('pxTestMode')}</span> : null}
                            {pixel.lastSentAt ? (
                                <span className="ship-meta">
                                    {t('pxLastSent')} · {formatDate(pixel.lastSentAt, locale)}
                                </span>
                            ) : null}
                        </div>
                    ) : null}
                    {pixel?.lastError ? (
                        <p className="field-hint pixel-error">
                            {t('pxLastError')} ({formatDate(pixel.lastErrorAt, locale)}): {pixel.lastError}
                        </p>
                    ) : null}
                </div>
                {pixel ? (
                    <div className="toolbar-actions">
                        <button type="button" className="button secondary small" onClick={() => setOpen(!open)}>
                            {open ? t('shipHide') : t('shipConfigure')}
                        </button>
                        <button
                            type="button"
                            className={pixel.enabled ? 'button secondary small' : 'button primary small'}
                            onClick={() => void toggle()}
                            disabled={busy !== null}
                        >
                            {pixel.enabled ? t('pxDisable') : t('pxEnable')}
                        </button>
                    </div>
                ) : null}
            </div>

            {notice ? (
                <p className="notice success" role="status">
                    {notice}
                </p>
            ) : null}
            {error ? (
                <p className="notice error" role="alert">
                    {error}
                </p>
            ) : null}

            {open ? (
                <div className="form-stack compact">
                    <div className="field-grid">
                        <div className="field">
                            <label className="field-label" htmlFor={`${id}-name`}>
                                {t('pxName')}
                            </label>
                            <input
                                id={`${id}-name`}
                                className="field-input"
                                value={form.name}
                                placeholder={t('pxNamePlaceholder')}
                                onChange={(event) => set('name', event.target.value)}
                            />
                        </div>
                        <div className="field">
                            <label className="field-label" htmlFor={`${id}-pixel`}>
                                {isGoogle ? t('pxTagId') : platform === 'TIKTOK' ? t('pxPixelCode') : t('pxPixelId')}
                            </label>
                            <input
                                id={`${id}-pixel`}
                                className="field-input"
                                value={form.pixelId}
                                autoComplete="off"
                                placeholder={isGoogle ? 'AW-123456789 / G-XXXXXXX' : platform === 'TIKTOK' ? 'C4ABCDEF...' : '123456789012345'}
                                onChange={(event) => set('pixelId', event.target.value)}
                            />
                            <p className="field-hint">{idHelp}</p>
                        </div>
                    </div>

                    <div className="ship-checks">
                        <label className="checkbox-field">
                            <input type="checkbox" checked={form.browserEnabled} onChange={(event) => set('browserEnabled', event.target.checked)} />
                            {t('pxBrowserEvents')}
                        </label>
                        <label className="checkbox-field">
                            <input type="checkbox" checked={form.serverEnabled} onChange={(event) => set('serverEnabled', event.target.checked)} />
                            {isGoogle ? t('pxServerEventsGoogle') : t('pxServerEvents')}
                        </label>
                    </div>

                    {form.serverEnabled ? (
                        <div className="field-grid">
                            {isGoogle ? (
                                <div className="field">
                                    <label className="field-label" htmlFor={`${id}-mid`}>
                                        {t('pxMeasurementId')}
                                    </label>
                                    <input
                                        id={`${id}-mid`}
                                        className="field-input"
                                        value={form.measurementId}
                                        placeholder="G-XXXXXXXXXX"
                                        onChange={(event) => set('measurementId', event.target.value)}
                                    />
                                </div>
                            ) : null}
                            <div className="field">
                                <label className="field-label" htmlFor={`${id}-token`}>
                                    {tokenLabel}
                                </label>
                                <input
                                    id={`${id}-token`}
                                    className="field-input"
                                    type="password"
                                    autoComplete="off"
                                    value={form.accessToken}
                                    placeholder={pixel?.hasAccessToken && !form.removeToken ? '••••••••' : ''}
                                    onChange={(event) => setForm((current) => ({ ...current, accessToken: event.target.value, removeToken: false }))}
                                />
                                <p className="field-hint">
                                    {pixel?.hasAccessToken ? `${t('shipSecretSaved')} ` : ''}
                                    {tokenHelp}
                                </p>
                                {pixel?.hasAccessToken ? (
                                    <label className="checkbox-field">
                                        <input type="checkbox" checked={form.removeToken} onChange={(event) => set('removeToken', event.target.checked)} />
                                        {t('pxRemoveToken')}
                                    </label>
                                ) : null}
                            </div>
                            {!isGoogle ? (
                                <div className="field">
                                    <label className="field-label" htmlFor={`${id}-test`}>
                                        {t('pxTestCode')} ({t('shipOptional')})
                                    </label>
                                    <input
                                        id={`${id}-test`}
                                        className="field-input"
                                        value={form.testEventCode}
                                        placeholder="TEST12345"
                                        onChange={(event) => set('testEventCode', event.target.value)}
                                    />
                                    <p className="field-hint">{t('pxTestCodeHelp')}</p>
                                </div>
                            ) : null}
                        </div>
                    ) : null}

                    <div className="field">
                        <label className="field-label" htmlFor={`${id}-trigger`}>
                            {t('pxPurchaseTrigger')}
                        </label>
                        <select
                            id={`${id}-trigger`}
                            className="field-input"
                            value={form.purchaseTrigger}
                            onChange={(event) => set('purchaseTrigger', event.target.value as PurchaseTrigger)}
                        >
                            {PURCHASE_TRIGGERS.map((trigger) => (
                                <option key={trigger} value={trigger}>
                                    {t(TRIGGER_KEY[trigger])}
                                </option>
                            ))}
                        </select>
                        <p className="field-hint">{t('pxPurchaseTriggerHelp')}</p>
                    </div>

                    <fieldset className="field">
                        <legend className="field-label">{t('pxEvents')}</legend>
                        <div className="ship-checks">
                            {TRACKING_EVENTS.map((name) => (
                                <label className="checkbox-field" key={name}>
                                    <input
                                        type="checkbox"
                                        checked={form.events.includes(name)}
                                        onChange={(event) => toggleEvent(name, event.target.checked)}
                                    />
                                    {t(EVENT_KEY[name])}
                                </label>
                            ))}
                        </div>
                    </fieldset>

                    {isGoogle && isAdsTag ? (
                        <fieldset className="field">
                            <legend className="field-label">{t('pxLabels')}</legend>
                            <p className="field-hint">{t('pxLabelsHelp')}</p>
                            <div className="field-grid">
                                {(['Purchase', 'Lead', 'InitiateCheckout', 'AddToCart'] as const).map((name) => (
                                    <div className="field" key={name}>
                                        <label className="field-label" htmlFor={`${id}-label-${name}`}>
                                            {t(EVENT_KEY[name])}
                                        </label>
                                        <input
                                            id={`${id}-label-${name}`}
                                            className="field-input"
                                            value={form.labels[name] ?? ''}
                                            placeholder="AbC-D_efG-h12"
                                            onChange={(event) => set('labels', { ...form.labels, [name]: event.target.value })}
                                        />
                                    </div>
                                ))}
                            </div>
                        </fieldset>
                    ) : null}
                    {isGoogle ? (
                        <label className="checkbox-field">
                            <input
                                type="checkbox"
                                checked={form.enhancedConversions}
                                onChange={(event) => set('enhancedConversions', event.target.checked)}
                            />
                            {t('pxEnhanced')}
                        </label>
                    ) : null}

                    <div className="toolbar-actions">
                        <button type="button" className="button primary small" onClick={() => void save()} disabled={busy !== null}>
                            {busy === 'save' ? t('pxSaving') : t('pxSave')}
                        </button>
                        {pixel ? (
                            <button type="button" className="button danger small" onClick={remove} disabled={busy !== null}>
                                {t('pxRemove')}
                            </button>
                        ) : (
                            <button type="button" className="button secondary small" onClick={onCancel} disabled={busy !== null}>
                                {t('pxCancel')}
                            </button>
                        )}
                    </div>

                    {pixel?.serverEnabled ? (
                        <div className="pixel-test">
                            <h4 className="order-block-title">{t('pxTestTitle')}</h4>
                            <p className="field-hint">{isGoogle ? t('pxTestHelpGoogle') : t('pxTestHelp')}</p>
                            <div className="ship-inline">
                                <select
                                    className="field-input"
                                    aria-label={t('pxEvents')}
                                    value={testEvent}
                                    onChange={(event) => setTestEvent(event.target.value as TrackingEventName)}
                                >
                                    {TRACKING_EVENTS.map((name) => (
                                        <option key={name} value={name}>
                                            {t(EVENT_KEY[name])}
                                        </option>
                                    ))}
                                </select>
                                <button type="button" className="button secondary small" onClick={() => void test()} disabled={busy !== null}>
                                    {busy === 'test' ? t('pxTesting') : t('pxSendTest')}
                                </button>
                            </div>
                            {testResult ? (
                                <div className={testResult.ok ? 'notice success' : 'notice error'} role="status">
                                    <strong className="notice-title">{testResult.ok ? t('pxTestOk') : t('pxTestFailed')}</strong>
                                    <span>{testResult.message}</span>
                                    {testResult.response ? <code className="pixel-response">{testResult.response}</code> : null}
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            ) : null}
        </section>
    );
}

interface EventLogProps {
    pixels: AdminTrackingPixel[];
    t: Translate;
    locale: Locale;
    version: number;
}

function EventLog({ pixels, t, locale, version }: EventLogProps): React.JSX.Element {
    const [pixelId, setPixelId] = useState('');
    const [status, setStatus] = useState<TrackingEventStatus | ''>('');
    const [page, setPage] = useState(1);
    const [data, setData] = useState<AdminTrackingEventList | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        setError(null);
        try {
            setData(
                await adminApi.listTrackingEvents({
                    pixelId: pixelId || undefined,
                    status: status || undefined,
                    page,
                    limit: 25,
                }),
            );
        } catch (caught) {
            setError(apiMessage(caught, t('pxLoadError')));
        }
    }, [pixelId, status, page, t]);

    useEffect(() => {
        void load();
    }, [load, version]);

    const retry = async (ids?: string[]) => {
        setBusy(true);
        try {
            await adminApi.retryTrackingEvents(ids ? { ids } : { pixelId: pixelId || undefined });
            await load();
        } catch (caught) {
            setError(apiMessage(caught, t('pxActionError')));
        } finally {
            setBusy(false);
        }
    };

    const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

    return (
        <section className="section-card" aria-labelledby="pixel-log-title">
            <div className="ship-card-head">
                <div className="ship-card-title">
                    <h3 className="section-title" id="pixel-log-title">
                        {t('pxLogTitle')}
                    </h3>
                    <p className="field-hint">{t('pxLogSubtitle')}</p>
                    {data ? (
                        <div className="ship-badges">
                            {TRACKING_EVENT_STATUSES.map((value) => (
                                <span key={value} className={`badge order-status ${STATUS_TONE[value]}`}>
                                    {t(STATUS_KEY[value])} · {data.counts[value] ?? 0}
                                </span>
                            ))}
                        </div>
                    ) : null}
                </div>
                <div className="toolbar-actions">
                    <select
                        className="field-input"
                        aria-label={t('pxFilterPixel')}
                        value={pixelId}
                        onChange={(event) => {
                            setPixelId(event.target.value);
                            setPage(1);
                        }}
                    >
                        <option value="">{t('pxAllPixels')}</option>
                        {pixels.map((pixel) => (
                            <option key={pixel.id} value={pixel.id}>
                                {pixel.name}
                            </option>
                        ))}
                    </select>
                    <select
                        className="field-input"
                        aria-label={t('pxFilterStatus')}
                        value={status}
                        onChange={(event) => {
                            setStatus(event.target.value as TrackingEventStatus | '');
                            setPage(1);
                        }}
                    >
                        <option value="">{t('pxAllStatuses')}</option>
                        {TRACKING_EVENT_STATUSES.map((value) => (
                            <option key={value} value={value}>
                                {t(STATUS_KEY[value])}
                            </option>
                        ))}
                    </select>
                    <button type="button" className="button secondary small" onClick={() => void load()}>
                        {t('refresh')}
                    </button>
                    {(data?.counts.FAILED ?? 0) > 0 ? (
                        <button type="button" className="button secondary small" disabled={busy} onClick={() => void retry()}>
                            {t('pxRetryFailed')}
                        </button>
                    ) : null}
                </div>
            </div>

            {error ? (
                <p className="notice error" role="alert">
                    {error}
                </p>
            ) : null}

            {!data ? (
                <span className="state-spinner" aria-hidden="true" />
            ) : data.items.length === 0 ? (
                <p className="field-hint">{t('pxLogEmpty')}</p>
            ) : (
                <div className="table-scroll">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>{t('pxWhen')}</th>
                                <th>{t('pxPixel')}</th>
                                <th>{t('pxEvent')}</th>
                                <th>{t('pxSource')}</th>
                                <th>{t('pxStatus')}</th>
                                <th>{t('pxDetails')}</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {data.items.map((event) => (
                                <tr key={event.id}>
                                    <td>{formatDate(event.createdAt, locale)}</td>
                                    <td>{event.pixelName}</td>
                                    <td>
                                        {t(EVENT_KEY[event.eventName])}
                                        {event.value !== null ? ` · ${event.value.toLocaleString(locale === 'ar' ? 'ar-DZ' : locale)} DA` : ''}
                                    </td>
                                    <td>
                                        {event.origin === 'ORDER' ? event.orderNumber ?? t('pxOriginOrder') : event.origin === 'TEST' ? t('pxOriginTest') : t('pxOriginBrowser')}
                                    </td>
                                    <td>
                                        <span className={`badge order-status ${STATUS_TONE[event.status]}`}>{t(STATUS_KEY[event.status])}</span>
                                        {event.attempts > 1 ? <span className="ship-meta"> ×{event.attempts}</span> : null}
                                    </td>
                                    <td className="pixel-detail" title={event.response ?? undefined}>
                                        {event.lastError ?? (event.sentAt ? formatDate(event.sentAt, locale) : '')}
                                    </td>
                                    <td className="table-actions">
                                        {event.status === 'FAILED' || event.status === 'SKIPPED' ? (
                                            <button type="button" className="button secondary small" disabled={busy} onClick={() => void retry([event.id])}>
                                                {t('pxRetry')}
                                            </button>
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
    );
}
