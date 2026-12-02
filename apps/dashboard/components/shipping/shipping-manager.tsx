'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    AdminRole,
    type CarrierAccountPayload,
    type CarrierLocationSummary,
    type CarrierSummary,
    type LocationSyncReport,
    type ShippingGeoReference,
    type ShippingQuoteResponse,
} from '@repo/types';
import { AdminApiError, adminApi } from '../../lib/admin-api';
import type { Locale, TranslationKey } from '../../lib/i18n';
import { useAuth } from '../providers/auth-provider';
import { useDashboard } from '../providers/dashboard-provider';

type Translate = (key: TranslationKey) => string;

interface Named {
    name_fr: string;
    name_ar: string;
}

function placeName(entry: Named, locale: Locale): string {
    return locale === 'ar' ? entry.name_ar || entry.name_fr : entry.name_fr || entry.name_ar;
}

function apiMessage(caught: unknown, fallback: string): string {
    return caught instanceof AdminApiError ? caught.message : fallback;
}

function formatDate(value: string | null, locale: Locale): string {
    return value ? new Date(value).toLocaleString(locale === 'ar' ? 'ar-DZ' : locale) : '';
}

function fill(template: string, values: Record<string, number>): string {
    return template.replace(/\{(\w+)\}/g, (match, key: string) =>
        key in values ? String(values[key]) : match,
    );
}

function formatPrice(value: number, locale: Locale): string {
    return `${value.toLocaleString(locale === 'ar' ? 'ar-DZ' : locale)} DA`;
}

interface AccountForm {
    credentials: Record<string, string>;
    displayName: string;
    originWilayaCode: string;
    homeDeliveryEnabled: boolean;
    stopDeskEnabled: boolean;
    baseUrl: string;
}

function formFromCarrier(carrier: CarrierSummary): AccountForm {
    const account = carrier.account;
    const credentials: Record<string, string> = {};
    for (const field of carrier.credentialFields) {
        // Secrets are never sent back: an empty input keeps the saved value.
        credentials[field.key] = field.secret ? '' : (account?.credentials[field.key] ?? '');
    }
    return {
        credentials,
        displayName: account?.displayName ?? '',
        originWilayaCode: account?.settings.originWilayaCode ?? '',
        homeDeliveryEnabled: account?.settings.homeDeliveryEnabled ?? true,
        stopDeskEnabled: account?.settings.stopDeskEnabled ?? true,
        baseUrl: account?.settings.baseUrl ?? '',
    };
}

export function ShippingManager(): React.JSX.Element {
    const { admin } = useAuth();
    const { t, locale } = useDashboard();
    const canManage = admin?.role === AdminRole.SYSTEM || admin?.role === AdminRole.MANAGER;

    const [carriers, setCarriers] = useState<CarrierSummary[]>([]);
    const [geo, setGeo] = useState<ShippingGeoReference | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const [list, reference] = await Promise.all([
                adminApi.listCarriers(),
                adminApi.shippingGeography(),
            ]);
            setCarriers(list);
            setGeo(reference);
        } catch (caught) {
            setLoadError(apiMessage(caught, t('shipLoadError')));
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        void load();
    }, [load]);

    const replaceCarrier = (updated: CarrierSummary) => {
        setCarriers((current) => current.map((item) => (item.code === updated.code ? updated : item)));
    };

    const available = carriers.filter((carrier) => carrier.implemented);
    const upcoming = carriers.filter((carrier) => !carrier.implemented);

    return (
        <>
            <header className="page-heading toolbar">
                <div>
                    <h2 className="page-title">{t('shipTitle')}</h2>
                    <p className="page-subtitle">{t('shipSubtitle')}</p>
                </div>
                <div className="toolbar-actions">
                    <button
                        type="button"
                        className="button secondary small"
                        onClick={() => void load()}
                        disabled={loading}
                    >
                        {t('refresh')}
                    </button>
                </div>
            </header>

            {!canManage ? (
                <div className="notice info" role="note">
                    <strong className="notice-title">{t('catalogReadOnlyTitle')}</strong>
                    <span>{t('catalogReadOnlyDescription')}</span>
                </div>
            ) : null}

            {loading ? (
                <div className="center-state">
                    <span className="state-spinner" aria-hidden="true" />
                </div>
            ) : loadError || !geo ? (
                <div className="empty-state">
                    <p className="state-text">{loadError}</p>
                    <button type="button" className="button secondary small" onClick={() => void load()}>
                        {t('retry')}
                    </button>
                </div>
            ) : (
                <>
                    {available.map((carrier) => (
                        <CarrierCard
                            key={carrier.code}
                            carrier={carrier}
                            geo={geo}
                            canManage={canManage}
                            onUpdated={replaceCarrier}
                            onRemoved={() => void load()}
                        />
                    ))}

                    {upcoming.length > 0 ? (
                        <section className="section-card ship-upcoming" aria-label={t('shipComingSoon')}>
                            <h3 className="section-title">{t('shipComingSoon')}</h3>
                            <ul className="ship-upcoming-list">
                                {upcoming.map((carrier) => (
                                    <li key={carrier.code} className="badge inactive">
                                        {carrier.name}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ) : null}

                    <QuoteTester geo={geo} t={t} locale={locale} />
                </>
            )}
        </>
    );
}

interface CarrierCardProps {
    carrier: CarrierSummary;
    geo: ShippingGeoReference;
    canManage: boolean;
    onUpdated: (carrier: CarrierSummary) => void;
    onRemoved: () => void;
}

function CarrierCard({ carrier, geo, canManage, onUpdated, onRemoved }: CarrierCardProps): React.JSX.Element {
    const { t, locale } = useDashboard();
    const account = carrier.account;
    const [open, setOpen] = useState(!account);
    const [form, setForm] = useState<AccountForm>(() => formFromCarrier(carrier));
    const [busy, setBusy] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [report, setReport] = useState<LocationSyncReport | null>(null);
    const [copied, setCopied] = useState(false);
    const [showMatches, setShowMatches] = useState(false);

    const run = async (action: string, task: () => Promise<string | null>) => {
        setBusy(action);
        setNotice(null);
        setError(null);
        try {
            setNotice(await task());
        } catch (caught) {
            setError(apiMessage(caught, t('shipActionError')));
        } finally {
            setBusy(null);
        }
    };

    const save = () =>
        run('save', async () => {
            const credentials: Record<string, string> = {};
            for (const field of carrier.credentialFields) {
                const value = form.credentials[field.key]?.trim() ?? '';
                if (field.secret && !value) continue;
                credentials[field.key] = value;
            }
            const payload: CarrierAccountPayload = {
                credentials,
                displayName: form.displayName.trim() || null,
                settings: {
                    originWilayaCode: form.originWilayaCode || null,
                    homeDeliveryEnabled: form.homeDeliveryEnabled,
                    stopDeskEnabled: form.stopDeskEnabled,
                    baseUrl: form.baseUrl.trim() || null,
                },
            };
            const updated = await adminApi.saveCarrier(carrier.code, payload);
            onUpdated(updated);
            setForm(formFromCarrier(updated));
            return t('shipSaved');
        });

    const test = () =>
        run('test', async () => {
            onUpdated(await adminApi.testCarrier(carrier.code));
            return t('shipTestOk');
        });

    const sync = () =>
        run('sync', async () => {
            const result = await adminApi.syncCarrierLocations(carrier.code);
            setReport(result);
            onUpdated({
                ...carrier,
                account: account ? { ...account, lastSyncedAt: new Date().toISOString() } : null,
            });
            return null;
        });

    const toggle = () =>
        run('toggle', async () => {
            onUpdated(await adminApi.saveCarrier(carrier.code, { enabled: !account?.enabled }));
            return null;
        });

    const remove = () => {
        if (!window.confirm(t('shipRemoveConfirm'))) return;
        void run('remove', async () => {
            await adminApi.removeCarrier(carrier.code);
            onRemoved();
            return null;
        });
    };

    const copyWebhook = async () => {
        if (!account) return;
        try {
            await navigator.clipboard.writeText(account.webhookUrl);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        } catch {
            // Clipboard blocked: the URL stays selectable in the field.
        }
    };

    const setCredential = (key: string, value: string) =>
        setForm((current) => ({ ...current, credentials: { ...current.credentials, [key]: value } }));

    const titleId = `carrier-${carrier.code}-title`;

    return (
        <section className="section-card ship-card" aria-labelledby={titleId}>
            <div className="ship-card-head">
                <div className="ship-card-title">
                    <h3 className="section-title" id={titleId}>
                        {account?.displayName || carrier.name}
                    </h3>
                    <div className="ship-badges">
                        {!account ? (
                            <span className="badge inactive">{t('shipNotConfigured')}</span>
                        ) : account.enabled ? (
                            <span className="badge active">{t('shipEnabled')}</span>
                        ) : (
                            <span className="badge inactive">{t('shipDisabled')}</span>
                        )}
                        {account ? (
                            <span className="ship-meta">
                                {account.lastVerifiedAt
                                    ? `${t('shipVerified')} · ${formatDate(account.lastVerifiedAt, locale)}`
                                    : t('shipNotVerified')}
                            </span>
                        ) : null}
                        {account ? (
                            <span className="ship-meta">
                                {account.lastSyncedAt
                                    ? `${t('shipLastSync')} · ${formatDate(account.lastSyncedAt, locale)}`
                                    : t('shipNeverSynced')}
                            </span>
                        ) : null}
                    </div>
                </div>
                <div className="toolbar-actions">
                    <button type="button" className="button secondary small" onClick={() => setOpen(!open)}>
                        {open ? t('shipHide') : t('shipConfigure')}
                    </button>
                    {canManage && account ? (
                        <>
                            <button
                                type="button"
                                className="button secondary small"
                                onClick={() => void test()}
                                disabled={busy !== null}
                            >
                                {busy === 'test' ? t('shipTesting') : t('shipTest')}
                            </button>
                            <button
                                type="button"
                                className="button secondary small"
                                onClick={() => void sync()}
                                disabled={busy !== null}
                            >
                                {busy === 'sync' ? t('shipSyncing') : t('shipSync')}
                            </button>
                            <button
                                type="button"
                                className={account.enabled ? 'button secondary small' : 'button primary small'}
                                onClick={() => void toggle()}
                                disabled={busy !== null}
                            >
                                {account.enabled ? t('shipDisable') : t('shipEnable')}
                            </button>
                        </>
                    ) : null}
                </div>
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
            {report ? (
                <p className="notice info" role="status">
                    {fill(t('shipSyncReport'), {
                        wilayas: report.wilayas,
                        communes: report.communes,
                        desks: report.stopDesks,
                        unmatched: report.unmatched,
                        ambiguous: report.ambiguous + report.duplicates,
                    })}
                </p>
            ) : null}

            {open ? (
                <div className="form-stack compact">
                    <div className="field-grid">
                        {carrier.credentialFields.map((field) => {
                            const saved = account?.configuredSecrets.includes(field.key) ?? false;
                            const id = `carrier-${carrier.code}-${field.key}`;
                            return (
                                <div className="field" key={field.key}>
                                    <label className="field-label" htmlFor={id}>
                                        {field.label}
                                        {field.required ? null : ` (${t('shipOptional')})`}
                                    </label>
                                    <input
                                        id={id}
                                        className="field-input"
                                        type={field.secret ? 'password' : 'text'}
                                        autoComplete="off"
                                        value={form.credentials[field.key] ?? ''}
                                        placeholder={field.secret && saved ? '••••••••' : ''}
                                        disabled={!canManage}
                                        onChange={(event) => setCredential(field.key, event.target.value)}
                                    />
                                    {field.secret && saved ? (
                                        <p className="field-hint">{t('shipSecretSaved')}</p>
                                    ) : field.help ? (
                                        <p className="field-hint">{field.help}</p>
                                    ) : null}
                                </div>
                            );
                        })}
                    </div>

                    <div className="field-grid">
                        <div className="field">
                            <label className="field-label" htmlFor={`carrier-${carrier.code}-origin`}>
                                {t('shipOriginWilaya')}
                            </label>
                            <select
                                id={`carrier-${carrier.code}-origin`}
                                className="field-input"
                                value={form.originWilayaCode}
                                disabled={!canManage}
                                onChange={(event) =>
                                    setForm((current) => ({ ...current, originWilayaCode: event.target.value }))
                                }
                            >
                                <option value="">{t('shipSelectWilaya')}</option>
                                {geo.wilayas.map((wilaya) => (
                                    <option key={wilaya.code} value={wilaya.code}>
                                        {wilaya.code} - {placeName(wilaya, locale)}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="field">
                            <label className="field-label" htmlFor={`carrier-${carrier.code}-name`}>
                                {t('shipDisplayName')} ({t('shipOptional')})
                            </label>
                            <input
                                id={`carrier-${carrier.code}-name`}
                                className="field-input"
                                value={form.displayName}
                                placeholder={carrier.name}
                                disabled={!canManage}
                                onChange={(event) =>
                                    setForm((current) => ({ ...current, displayName: event.target.value }))
                                }
                            />
                        </div>
                    </div>

                    <div className="ship-checks">
                        <label className="checkbox-field">
                            <input
                                type="checkbox"
                                checked={form.homeDeliveryEnabled}
                                disabled={!canManage || !carrier.capabilities.homeDelivery}
                                onChange={(event) =>
                                    setForm((current) => ({ ...current, homeDeliveryEnabled: event.target.checked }))
                                }
                            />
                            {t('shipHomeDelivery')}
                        </label>
                        <label className="checkbox-field">
                            <input
                                type="checkbox"
                                checked={form.stopDeskEnabled}
                                disabled={!canManage || !carrier.capabilities.stopDesk}
                                onChange={(event) =>
                                    setForm((current) => ({ ...current, stopDeskEnabled: event.target.checked }))
                                }
                            />
                            {t('shipStopDesk')}
                        </label>
                    </div>

                    {/* Ecotrack companies take their address in the "API URL" credential. */}
                    {carrier.credentialFields.some((field) => field.key === 'apiUrl') ? null : (
                        <div className="field">
                            <label className="field-label" htmlFor={`carrier-${carrier.code}-url`}>
                                {t('shipBaseUrl')} ({t('shipOptional')})
                            </label>
                            <input
                                id={`carrier-${carrier.code}-url`}
                                className="field-input"
                                value={form.baseUrl}
                                placeholder={t('shipBaseUrlHint')}
                                disabled={!canManage}
                                onChange={(event) => setForm((current) => ({ ...current, baseUrl: event.target.value }))}
                            />
                        </div>
                    )}

                    {account ? (
                        carrier.capabilities.webhooks ? (
                            <div className="field">
                                <label className="field-label" htmlFor={`carrier-${carrier.code}-webhook`}>
                                    {t('shipWebhookUrl')}
                                </label>
                                <div className="ship-inline">
                                    <input
                                        id={`carrier-${carrier.code}-webhook`}
                                        className="field-input"
                                        value={account.webhookUrl}
                                        readOnly
                                        onFocus={(event) => event.target.select()}
                                    />
                                    <button
                                        type="button"
                                        className="button secondary small"
                                        onClick={() => void copyWebhook()}
                                    >
                                        {copied ? t('shipCopied') : t('shipCopy')}
                                    </button>
                                </div>
                                <p className="field-hint">{t('shipWebhookHint')}</p>
                            </div>
                        ) : (
                            <p className="field-hint">{t('shipPolled')}</p>
                        )
                    ) : null}

                    {canManage ? (
                        <div className="toolbar-actions">
                            <button
                                type="button"
                                className="button primary small"
                                onClick={() => void save()}
                                disabled={busy !== null}
                            >
                                {busy === 'save' ? t('saving') : t('shipSaveAccount')}
                            </button>
                            {account ? (
                                <button
                                    type="button"
                                    className="button danger small"
                                    onClick={remove}
                                    disabled={busy !== null}
                                >
                                    {t('shipRemove')}
                                </button>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            ) : null}

            {account?.lastSyncedAt ? (
                <div className="ship-matches">
                    <button
                        type="button"
                        className="button secondary small"
                        onClick={() => setShowMatches(!showMatches)}
                    >
                        {t('shipReviewMatches')}
                    </button>
                    {showMatches ? <MatchReview carrierCode={carrier.code} geo={geo} canManage={canManage} /> : null}
                </div>
            ) : null}
        </section>
    );
}

interface MatchReviewProps {
    carrierCode: string;
    geo: ShippingGeoReference;
    canManage: boolean;
}

/** Carrier communes the matcher could not link, with a manual fix. */
function MatchReview({ carrierCode, geo, canManage }: MatchReviewProps): React.JSX.Element {
    const { t, locale } = useDashboard();
    const [rows, setRows] = useState<CarrierLocationSummary[] | null>(null);
    const [choice, setChoice] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setError(null);
        try {
            const [unmatched, ambiguous] = await Promise.all([
                adminApi.listCarrierLocations(carrierCode, { kind: 'COMMUNE', matchStatus: 'UNMATCHED' }),
                adminApi.listCarrierLocations(carrierCode, { kind: 'COMMUNE', matchStatus: 'AMBIGUOUS' }),
            ]);
            setRows([...ambiguous, ...unmatched]);
        } catch (caught) {
            setError(apiMessage(caught, t('shipActionError')));
        }
    }, [carrierCode, t]);

    useEffect(() => {
        void load();
    }, [load]);

    const communeByCode = useMemo(
        () => new Map(geo.communes.map((commune) => [commune.code, commune])),
        [geo],
    );

    const link = async (row: CarrierLocationSummary, communeCode: string | null) => {
        setError(null);
        try {
            await adminApi.setLocationMatch(row.id, communeCode);
            setRows((current) => current?.filter((item) => item.id !== row.id) ?? null);
        } catch (caught) {
            setError(apiMessage(caught, t('shipActionError')));
        }
    };

    if (error) {
        return (
            <p className="notice error" role="alert">
                {error}
            </p>
        );
    }
    if (!rows) return <span className="state-spinner" aria-hidden="true" />;
    if (rows.length === 0) return <p className="field-hint">{t('shipNoIssues')}</p>;

    return (
        <div className="table-scroll">
            <table className="data-table">
                <thead>
                    <tr>
                        <th>{t('shipCarrierName')}</th>
                        <th>{t('shipMatchStatus')}</th>
                        <th>{t('shipCommune')}</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row) => {
                        // Candidates first, then every commune of the same (58-split) wilaya.
                        const options = row.candidates.length
                            ? row.candidates.map((code) => communeByCode.get(code)).filter((c) => !!c)
                            : geo.communes.filter((commune) => commune.code.slice(0, 2) === row.wilayaCode);
                        return (
                            <tr key={row.id}>
                                <td>
                                    {row.name}
                                    {row.wilayaCode ? <span className="ship-meta"> · {row.wilayaCode}</span> : null}
                                </td>
                                <td>
                                    <span className="badge inactive">{row.matchStatus}</span>
                                </td>
                                <td>
                                    <select
                                        className="field-input"
                                        aria-label={t('shipCommune')}
                                        value={choice[row.id] ?? ''}
                                        disabled={!canManage}
                                        onChange={(event) =>
                                            setChoice((current) => ({ ...current, [row.id]: event.target.value }))
                                        }
                                    >
                                        <option value="">{t('shipSelectCommune')}</option>
                                        {options.map((commune) => (
                                            <option key={commune!.code} value={commune!.code}>
                                                {commune!.code} - {placeName(commune!, locale)}
                                            </option>
                                        ))}
                                    </select>
                                </td>
                                <td className="table-actions">
                                    {canManage ? (
                                        <>
                                            <button
                                                type="button"
                                                className="button primary small"
                                                disabled={!choice[row.id]}
                                                onClick={() => void link(row, choice[row.id] ?? null)}
                                            >
                                                {t('shipSetMatch')}
                                            </button>
                                            <button
                                                type="button"
                                                className="button secondary small"
                                                onClick={() => void link(row, null)}
                                            >
                                                {t('shipNotServed')}
                                            </button>
                                        </>
                                    ) : null}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

interface QuoteTesterProps {
    geo: ShippingGeoReference;
    t: Translate;
    locale: Locale;
}

function QuoteTester({ geo, t, locale }: QuoteTesterProps): React.JSX.Element {
    const [wilayaCode, setWilayaCode] = useState('');
    const [communeCode, setCommuneCode] = useState('');
    const [weight, setWeight] = useState('');
    const [result, setResult] = useState<ShippingQuoteResponse | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const communes = useMemo(
        () =>
            geo.communes
                .filter((commune) => commune.wilaya_code === wilayaCode)
                .sort((a, b) => placeName(a, locale).localeCompare(placeName(b, locale))),
        [geo, wilayaCode, locale],
    );

    const quote = async () => {
        setLoading(true);
        setError(null);
        setResult(null);
        try {
            const kg = Number(weight.replace(',', '.'));
            setResult(
                await adminApi.shippingQuote({
                    wilayaCode,
                    communeCode,
                    parcel: weight && kg > 0 ? { weight: kg } : undefined,
                }),
            );
        } catch (caught) {
            setError(apiMessage(caught, t('shipActionError')));
        } finally {
            setLoading(false);
        }
    };

    return (
        <section className="section-card" aria-labelledby="ship-quote-title">
            <h3 className="section-title" id="ship-quote-title">
                {t('shipQuoteTitle')}
            </h3>
            <p className="field-hint">{t('shipQuoteSubtitle')}</p>
            <div className="ship-quote-form">
                <div className="field">
                    <label className="field-label" htmlFor="ship-quote-wilaya">
                        {t('shipWilaya')}
                    </label>
                    <select
                        id="ship-quote-wilaya"
                        className="field-input"
                        value={wilayaCode}
                        onChange={(event) => {
                            setWilayaCode(event.target.value);
                            setCommuneCode('');
                        }}
                    >
                        <option value="">{t('shipSelectWilaya')}</option>
                        {geo.wilayas.map((wilaya) => (
                            <option key={wilaya.code} value={wilaya.code}>
                                {wilaya.code} - {placeName(wilaya, locale)}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="field">
                    <label className="field-label" htmlFor="ship-quote-commune">
                        {t('shipCommune')}
                    </label>
                    <select
                        id="ship-quote-commune"
                        className="field-input"
                        value={communeCode}
                        disabled={!wilayaCode}
                        onChange={(event) => setCommuneCode(event.target.value)}
                    >
                        <option value="">{t('shipSelectCommune')}</option>
                        {communes.map((commune) => (
                            <option key={commune.code} value={commune.code}>
                                {placeName(commune, locale)}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="field">
                    <label className="field-label" htmlFor="ship-quote-weight">
                        {t('shipWeight')} ({t('shipOptional')})
                    </label>
                    <input
                        id="ship-quote-weight"
                        className="field-input"
                        inputMode="decimal"
                        value={weight}
                        placeholder="1"
                        onChange={(event) => setWeight(event.target.value)}
                    />
                </div>
                <button
                    type="button"
                    className="button primary small"
                    disabled={!communeCode || loading}
                    onClick={() => void quote()}
                >
                    {loading ? t('shipQuoting') : t('shipGetQuotes')}
                </button>
            </div>

            {error ? (
                <p className="notice error" role="alert">
                    {error}
                </p>
            ) : null}

            {result ? (
                <>
                    {result.errors.map((item) => (
                        <p className="notice error" role="alert" key={item.carrierCode}>
                            {item.carrierCode}: {item.message}
                        </p>
                    ))}
                    {result.quotes.length === 0 ? (
                        <p className="field-hint">{t('shipNoQuotes')}</p>
                    ) : (
                        <div className="table-scroll">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>{t('shipCarrier')}</th>
                                        <th>{t('shipDeliveryType')}</th>
                                        <th className="text-right">{t('shipPrice')}</th>
                                        <th>{t('shipStopDesks')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {result.quotes.map((quote) => (
                                        <tr key={`${quote.carrierCode}-${quote.deliveryType}`}>
                                            <td>{quote.carrierName}</td>
                                            <td>{quote.deliveryType === 'HOME' ? t('shipHome') : t('shipDesk')}</td>
                                            <td className="table-price text-right">{formatPrice(quote.price, locale)}</td>
                                            <td>
                                                {quote.stopDesks.length > 0 ? (
                                                    <details>
                                                        <summary>{quote.stopDesks.length}</summary>
                                                        <ul className="ship-desk-list">
                                                            {quote.stopDesks.map((desk) => (
                                                                <li key={desk.id}>
                                                                    <strong>{desk.name.trim()}</strong>
                                                                    {desk.address ? ` · ${desk.address}` : ''}
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    </details>
                                                ) : (
                                                    '-'
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </>
            ) : null}
        </section>
    );
}
