'use client';

import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import {
    AdminRole,
    HEADER_BRANDS,
    parseYouTubeVideoId,
    SOCIAL_PLATFORMS,
    toYouTubeEmbedUrl,
    type HeaderBrand,
    type PublicStoreInfo,
    type SocialPlatform,
    type StoreInfoPayload,
} from '@repo/types';
import { AdminApiError, adminApi, resolveMediaUrl } from '../../lib/admin-api';
import { GalleryManager } from '../gallery/gallery-manager';
import { LandingPageManager } from '../landing/landing-page-manager';
import { useAuth } from '../providers/auth-provider';
import { useDashboard } from '../providers/dashboard-provider';
import type { TranslationKey } from '../../lib/i18n';

type StoreTab = 'details' | 'gallery' | 'landing';

const STORE_TABS: readonly StoreTab[] = ['details', 'gallery', 'landing'];

const STORE_TAB_LABELS: Record<StoreTab, TranslationKey> = {
    details: 'storeTabDetails',
    gallery: 'storeTabGallery',
    landing: 'storeTabLanding',
};

const HEADER_BRAND_LABELS: Record<HeaderBrand, TranslationKey> = {
    both: 'storeNavbarBoth',
    logo: 'storeNavbarLogo',
    name: 'storeNavbarName',
    image: 'storeNavbarImage',
};

const SOCIAL_LABELS: Record<SocialPlatform, string> = {
    tiktok: 'TikTok',
    youtube: 'YouTube',
    instagram: 'Instagram',
    x: 'X',
    facebook: 'Facebook',
    linkedin: 'LinkedIn',
    ouedkniss: 'Ouedkniss',
};

interface SocialField {
    enabled: boolean;
    url: string;
}

interface StoreForm {
    name: string;
    description: string;
    logo: string;
    headerBrand: HeaderBrand;
    headerLogo: string;
    email: string;
    website: string;
    address: string;
    mapQuery: string;
    homeVideoEnabled: boolean;
    homeVideoUrl: string;
    phones: string[];
    social: Record<SocialPlatform, SocialField>;
}

function emptySocial(): Record<SocialPlatform, SocialField> {
    return Object.fromEntries(
        SOCIAL_PLATFORMS.map((platform) => [platform, { enabled: false, url: '' }])
    ) as Record<SocialPlatform, SocialField>;
}

function formFromStore(info: PublicStoreInfo): StoreForm {
    const social = emptySocial();
    info.socialLinks.forEach((link) => {
        social[link.platform] = { enabled: true, url: link.url };
    });
    return {
        name: info.name,
        description: info.description,
        logo: info.logo,
        headerBrand: info.headerBrand,
        headerLogo: info.headerLogo,
        email: info.email,
        website: info.website,
        address: info.address,
        mapQuery: info.mapQuery,
        homeVideoEnabled: info.homeVideoEnabled,
        homeVideoUrl: info.homeVideoUrl,
        phones: info.phones.map((phone) => phone.number),
        social,
    };
}

function apiMessage(caught: unknown, fallback: string): string {
    return caught instanceof AdminApiError ? caught.message : fallback;
}

function isValidUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
}

export function StoreManager(): React.JSX.Element {
    const { admin } = useAuth();
    const { t } = useDashboard();
    const canManage = admin?.role === AdminRole.SYSTEM || admin?.role === AdminRole.MANAGER;

    const [store, setStore] = useState<PublicStoreInfo | null>(null);
    const [form, setForm] = useState<StoreForm | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [formError, setFormError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [uploadingLogo, setUploadingLogo] = useState<'logo' | 'headerLogo' | null>(null);
    const [tab, setTab] = useState<StoreTab>('details');

    /** Mirrors the storefront navbar, which falls back to the name without an image. */
    const navbarImage =
        !form || form.headerBrand === 'name'
            ? ''
            : form.headerBrand === 'image'
              ? form.headerLogo.trim()
              : form.logo.trim();
    const videoPreviewUrl = form ? toYouTubeEmbedUrl(form.homeVideoUrl) : '';

    const loadStore = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const info = await adminApi.getStore();
            setStore(info);
            setForm(formFromStore(info));
        } catch (caught) {
            setLoadError(apiMessage(caught, t('storeLoadError')));
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        void loadStore();
    }, [loadStore]);

    const setField = <K extends keyof StoreForm>(field: K, value: StoreForm[K]) => {
        setForm((current) => (current ? { ...current, [field]: value } : current));
    };

    const setSocialField = (platform: SocialPlatform, patch: Partial<SocialField>) => {
        setForm((current) =>
            current
                ? {
                      ...current,
                      social: {
                          ...current.social,
                          [platform]: { ...current.social[platform], ...patch },
                      },
                  }
                : current,
        );
    };

    const handleLogoUpload = async (
        field: 'logo' | 'headerLogo',
        event: ChangeEvent<HTMLInputElement>,
    ) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        setFormError(null);
        setNotice(null);
        setUploadingLogo(field);
        try {
            const response = await adminApi.uploadImage(file, 'logo');
            setField(field, response.url);
        } catch (caught) {
            setFormError(apiMessage(caught, t('galleryImageError')));
        } finally {
            setUploadingLogo(null);
        }
    };

    const handleSave = async () => {
        if (!form) return;
        setFormError(null);
        setNotice(null);

        const name = form.name.trim();
        const email = form.email.trim();
        const homeVideoUrl = form.homeVideoUrl.trim();
        const phones = form.phones.map((phone) => phone.trim()).filter(Boolean);
        const socialLinks = SOCIAL_PLATFORMS.filter(
            (platform) => form.social[platform].enabled
        ).map((platform) => ({ platform, url: form.social[platform].url.trim() }));

        if (!name) {
            setFormError(t('storeNameRequired'));
            return;
        }
        if (form.headerBrand === 'image' && !form.headerLogo.trim()) {
            setFormError(t('storeNavbarImageRequired'));
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setFormError(t('storeEmailRequired'));
            return;
        }
        if (socialLinks.some((link) => !isValidUrl(link.url))) {
            setFormError(t('storeSocialUrlRequired'));
            return;
        }
        if ((form.homeVideoEnabled || homeVideoUrl) && !parseYouTubeVideoId(homeVideoUrl)) {
            setFormError(t('storeVideoUrlRequired'));
            return;
        }

        const payload: StoreInfoPayload = {
            name,
            description: form.description.trim(),
            logo: form.logo.trim(),
            headerBrand: form.headerBrand,
            headerLogo: form.headerLogo.trim(),
            email,
            website: form.website.trim(),
            address: form.address.trim(),
            mapQuery: form.mapQuery.trim(),
            homeVideoEnabled: form.homeVideoEnabled,
            homeVideoUrl,
            phones,
            socialLinks,
        };

        setSaving(true);
        try {
            const updated = await adminApi.updateStore(payload);
            setStore(updated);
            setForm(formFromStore(updated));
            setNotice(t('storeSaved'));
        } catch (caught) {
            setFormError(apiMessage(caught, t('storeSaveError')));
        } finally {
            setSaving(false);
        }
    };

    const savedForm = store ? formFromStore(store) : null;
    const dirty = Boolean(form && savedForm && JSON.stringify(form) !== JSON.stringify(savedForm));

    const handleDiscard = () => {
        if (!store) return;
        setForm(formFromStore(store));
        setFormError(null);
        setNotice(null);
    };

    return (
        <>
            <header className="page-heading toolbar">
                <div>
                    <h2 className="page-title">{t('storeTitle')}</h2>
                    <p className="page-subtitle">{t('storeSubtitle')}</p>
                </div>
                {tab === 'details' ? (
                    <div className="toolbar-actions">
                        <button
                            type="button"
                            className="button secondary small"
                            onClick={() => void loadStore()}
                            disabled={loading}
                        >
                            {t('refresh')}
                        </button>
                    </div>
                ) : null}
            </header>

            <div className="page-tabs" role="tablist" aria-label={t('storeTitle')}>
                {STORE_TABS.map((value) => (
                    <button
                        key={value}
                        type="button"
                        role="tab"
                        id={`store-tab-${value}`}
                        aria-selected={tab === value}
                        aria-controls={`store-panel-${value}`}
                        className={tab === value ? 'page-tab active' : 'page-tab'}
                        onClick={() => setTab(value)}
                    >
                        {t(STORE_TAB_LABELS[value])}
                    </button>
                ))}
            </div>

            {tab === 'gallery' ? (
                <div
                    className="store-panel"
                    role="tabpanel"
                    id="store-panel-gallery"
                    aria-labelledby="store-tab-gallery"
                >
                    <GalleryManager embedded />
                </div>
            ) : tab === 'landing' ? (
                <div
                    className="store-panel"
                    role="tabpanel"
                    id="store-panel-landing"
                    aria-labelledby="store-tab-landing"
                >
                    <LandingPageManager />
                </div>
            ) : (
                <div
                    className="store-panel"
                    role="tabpanel"
                    id="store-panel-details"
                    aria-labelledby="store-tab-details"
                >
                    {notice ? (
                        <p className="notice success" role="status">
                            {notice}
                        </p>
                    ) : null}
                    {formError ? (
                        <p className="notice error" role="alert">
                            {formError}
                        </p>
                    ) : null}
                    {!canManage ? (
                        <div className="notice info" role="note">
                            <strong className="notice-title">{t('catalogReadOnlyTitle')}</strong>
                            <span>{t('catalogReadOnlyDescription')}</span>
                        </div>
                    ) : null}

                    {loading ? (
                        <div className="center-state">
                            <span className="state-spinner" aria-hidden="true" />
                            <p className="state-text">{t('storeLoading')}</p>
                        </div>
                    ) : loadError ? (
                        <div className="empty-state">
                            <p className="state-text">{loadError}</p>
                            <button
                                type="button"
                                className="button secondary small"
                                onClick={() => void loadStore()}
                            >
                                {t('retry')}
                            </button>
                        </div>
                    ) : !form ? null : (
                        <>
                            <div className="store-layout">
                                <div className="store-column">
                                    <section className="section-card" aria-labelledby="store-identity-title">
                                        <h3 className="section-title" id="store-identity-title">
                                            {t('storeIdentity')}
                                        </h3>
                                        <div className="form-stack compact">
                                            <div className="field">
                                                <span className="field-label">{t('storeLogo')}</span>
                                                <div className="store-logo-field">
                                                    <div className="store-logo-box">
                                                        {form.logo ? (
                                                            <img
                                                                className="store-logo-preview"
                                                                src={resolveMediaUrl(form.logo)}
                                                                alt=""
                                                            />
                                                        ) : (
                                                            <span className="store-logo-placeholder" aria-hidden="true">
                                                                {(form.name.trim() || 'EC').slice(0, 2).toUpperCase()}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="store-logo-inputs">
                                                        <input
                                                            id="store-logo"
                                                            className="field-input"
                                                            aria-label={t('storeLogo')}
                                                            value={form.logo}
                                                            disabled={!canManage}
                                                            onChange={(event) => setField('logo', event.target.value)}
                                                            placeholder="/uploads/logo.png"
                                                        />
                                                        <div className="store-logo-actions">
                                                            {canManage ? (
                                                                <>
                                                                    <label className="button secondary small" htmlFor="store-logo-file">
                                                                        {uploadingLogo === 'logo' ? t('uploading') : t('uploadStoreLogo')}
                                                                    </label>
                                                                    <input
                                                                        id="store-logo-file"
                                                                        className="sr-only"
                                                                        type="file"
                                                                        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                                                                        aria-label={t('uploadStoreLogo')}
                                                                        disabled={uploadingLogo !== null || saving}
                                                                        onChange={(event) => void handleLogoUpload('logo', event)}
                                                                    />
                                                                </>
                                                            ) : null}
                                                            <span className="field-hint">{t('storeLogoHint')}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="field">
                                                <label className="field-label" htmlFor="store-name">
                                                    {t('storeName')}
                                                </label>
                                                <input
                                                    id="store-name"
                                                    className="field-input"
                                                    value={form.name}
                                                    disabled={!canManage}
                                                    onChange={(event) => setField('name', event.target.value)}
                                                />
                                            </div>
                                            <div className="field">
                                                <label className="field-label" htmlFor="store-description">
                                                    {t('storeDescription')}
                                                </label>
                                                <textarea
                                                    id="store-description"
                                                    className="field-input"
                                                    rows={4}
                                                    value={form.description}
                                                    disabled={!canManage}
                                                    onChange={(event) => setField('description', event.target.value)}
                                                />
                                            </div>
                                        </div>
                                    </section>

                                    <section className="section-card" aria-labelledby="store-navbar-title">
                                        <h3 className="section-title" id="store-navbar-title">
                                            {t('storeNavbar')}
                                        </h3>
                                        <p className="section-description">{t('storeNavbarHint')}</p>
                                        <div className="form-stack compact">
                                            <div
                                                className="store-navbar-options"
                                                role="radiogroup"
                                                aria-labelledby="store-navbar-title"
                                            >
                                                {HEADER_BRANDS.map((value) => (
                                                    <label key={value} className="store-navbar-option">
                                                        <input
                                                            type="radio"
                                                            name="store-navbar"
                                                            value={value}
                                                            checked={form.headerBrand === value}
                                                            disabled={!canManage}
                                                            onChange={() => setField('headerBrand', value)}
                                                        />
                                                        <span>{t(HEADER_BRAND_LABELS[value])}</span>
                                                    </label>
                                                ))}
                                            </div>
                                            {form.headerBrand === 'image' ? (
                                                <div className="field">
                                                    <label className="field-label" htmlFor="store-header-logo">
                                                        {t('storeNavbarImageField')}
                                                    </label>
                                                    <input
                                                        id="store-header-logo"
                                                        className="field-input"
                                                        value={form.headerLogo}
                                                        disabled={!canManage}
                                                        onChange={(event) => setField('headerLogo', event.target.value)}
                                                        placeholder="/uploads/navbar-logo.png"
                                                    />
                                                    <div className="store-logo-actions">
                                                        {canManage ? (
                                                            <>
                                                                <label className="button secondary small" htmlFor="store-header-logo-file">
                                                                    {uploadingLogo === 'headerLogo'
                                                                        ? t('uploading')
                                                                        : t('storeNavbarImageUpload')}
                                                                </label>
                                                                <input
                                                                    id="store-header-logo-file"
                                                                    className="sr-only"
                                                                    type="file"
                                                                    accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                                                                    aria-label={t('storeNavbarImageUpload')}
                                                                    disabled={uploadingLogo !== null || saving}
                                                                    onChange={(event) => void handleLogoUpload('headerLogo', event)}
                                                                />
                                                            </>
                                                        ) : null}
                                                        <span className="field-hint">{t('storeNavbarImageHint')}</span>
                                                    </div>
                                                </div>
                                            ) : null}
                                            <div className="field">
                                                <span className="field-label">{t('storeNavbarPreview')}</span>
                                                <div className="store-navbar-preview">
                                                    {navbarImage ? (
                                                        <img src={resolveMediaUrl(navbarImage)} alt="" />
                                                    ) : null}
                                                    {!navbarImage || form.headerBrand === 'both' ? (
                                                        <span>{form.name}</span>
                                                    ) : null}
                                                </div>
                                            </div>
                                        </div>
                                    </section>

                                    <section className="section-card" aria-labelledby="store-contact-title">
                                        <h3 className="section-title" id="store-contact-title">
                                            {t('storeContact')}
                                        </h3>
                                        <div className="form-stack compact">
                                            <div className="field-grid">
                                                <div className="field">
                                                    <label className="field-label" htmlFor="store-email">
                                                        {t('storeEmail')}
                                                    </label>
                                                    <input
                                                        id="store-email"
                                                        className="field-input"
                                                        type="email"
                                                        value={form.email}
                                                        disabled={!canManage}
                                                        onChange={(event) => setField('email', event.target.value)}
                                                    />
                                                </div>
                                                <div className="field">
                                                    <label className="field-label" htmlFor="store-website">
                                                        {t('storeWebsite')}
                                                    </label>
                                                    <input
                                                        id="store-website"
                                                        className="field-input"
                                                        value={form.website}
                                                        disabled={!canManage}
                                                        onChange={(event) => setField('website', event.target.value)}
                                                        placeholder="https://example.com"
                                                    />
                                                </div>
                                            </div>

                                            <div className="field">
                                                <span className="field-label">{t('storePhones')}</span>
                                                <div className="store-phone-list">
                                                    {form.phones.map((phone, index) => (
                                                        <div className="store-phone-row" key={index}>
                                                            <input
                                                                className="field-input"
                                                                type="tel"
                                                                aria-label={`${t('storePhone')} ${index + 1}`}
                                                                value={phone}
                                                                disabled={!canManage}
                                                                onChange={(event) =>
                                                                    setField(
                                                                        'phones',
                                                                        form.phones.map((item, itemIndex) =>
                                                                            itemIndex === index ? event.target.value : item
                                                                        )
                                                                    )
                                                                }
                                                            />
                                                            {canManage ? (
                                                                <button
                                                                    type="button"
                                                                    className="store-icon-button"
                                                                    aria-label={`${t('removePhone')} ${index + 1}`}
                                                                    title={t('removePhone')}
                                                                    onClick={() =>
                                                                        setField(
                                                                            'phones',
                                                                            form.phones.filter((_, itemIndex) => itemIndex !== index)
                                                                        )
                                                                    }
                                                                >
                                                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                                                        <path d="M6 6l12 12M18 6 6 18" />
                                                                    </svg>
                                                                </button>
                                                            ) : null}
                                                        </div>
                                                    ))}
                                                    {canManage ? (
                                                        <button
                                                            type="button"
                                                            className="button secondary small store-add-phone"
                                                            onClick={() => setField('phones', [...form.phones, ''])}
                                                        >
                                                            + {t('addPhone')}
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </div>

                                            <div className="field">
                                                <label className="field-label" htmlFor="store-address">
                                                    {t('storeAddress')}
                                                </label>
                                                <input
                                                    id="store-address"
                                                    className="field-input"
                                                    value={form.address}
                                                    disabled={!canManage}
                                                    onChange={(event) => setField('address', event.target.value)}
                                                />
                                            </div>

                                            <div className="field">
                                                <label className="field-label" htmlFor="store-map-query">
                                                    {t('storeMapQuery')}
                                                </label>
                                                <input
                                                    id="store-map-query"
                                                    className="field-input"
                                                    value={form.mapQuery}
                                                    disabled={!canManage}
                                                    onChange={(event) => setField('mapQuery', event.target.value)}
                                                    placeholder="36.7538, 3.0588"
                                                />
                                                <p className="field-hint">{t('storeMapHint')}</p>
                                                {store?.mapEmbedUrl ? (
                                                    <>
                                                        <iframe
                                                            className="store-map-frame"
                                                            src={store.mapEmbedUrl}
                                                            title={t('storeMapQuery')}
                                                            loading="lazy"
                                                            referrerPolicy="no-referrer-when-downgrade"
                                                        />
                                                        <a
                                                            className="text-link"
                                                            href={store.mapLink}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                        >
                                                            {t('storeMapLink')}
                                                        </a>
                                                    </>
                                                ) : (
                                                    <p className="store-media-empty">{t('storeMapPreview')}</p>
                                                )}
                                            </div>
                                        </div>
                                    </section>
                                </div>

                                <div className="store-column">
                                    <section className="section-card" aria-labelledby="store-social-title">
                                        <h3 className="section-title" id="store-social-title">
                                            {t('storeSocial')}
                                        </h3>
                                        <p className="section-description">{t('storeSocialHint')}</p>
                                        <div className="store-social-list">
                                            {SOCIAL_PLATFORMS.map((platform) => {
                                                const field = form.social[platform];
                                                return (
                                                    <div
                                                        className={field.enabled ? 'store-social-row enabled' : 'store-social-row'}
                                                        key={platform}
                                                    >
                                                        <label className="store-social-check">
                                                            <input
                                                                type="checkbox"
                                                                checked={field.enabled}
                                                                disabled={!canManage}
                                                                aria-label={`${t('storeUseSocial')} ${SOCIAL_LABELS[platform]}`}
                                                                onChange={(event) =>
                                                                    setSocialField(platform, { enabled: event.target.checked })
                                                                }
                                                            />
                                                            <span>{SOCIAL_LABELS[platform]}</span>
                                                        </label>
                                                        <input
                                                            className="field-input"
                                                            type="url"
                                                            aria-label={`${SOCIAL_LABELS[platform]} ${t('storeSocialUrl')}`}
                                                            placeholder="https://"
                                                            value={field.url}
                                                            disabled={!canManage || !field.enabled}
                                                            onChange={(event) =>
                                                                setSocialField(platform, { url: event.target.value })
                                                            }
                                                        />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </section>

                                    <section className="section-card" aria-labelledby="store-video-title">
                                        <div className="store-card-heading">
                                            <h3 className="section-title" id="store-video-title">
                                                {t('storeVideo')}
                                            </h3>
                                            <label className="store-social-check">
                                                <input
                                                    type="checkbox"
                                                    checked={form.homeVideoEnabled}
                                                    disabled={!canManage}
                                                    onChange={(event) =>
                                                        setField('homeVideoEnabled', event.target.checked)
                                                    }
                                                />
                                                <span>{t('storeVideoEnabled')}</span>
                                            </label>
                                        </div>
                                        <p className="section-description">{t('storeVideoHint')}</p>
                                        <div className="field">
                                            <label className="field-label" htmlFor="store-video-url">
                                                {t('storeVideoUrl')}
                                            </label>
                                            <input
                                                id="store-video-url"
                                                className="field-input"
                                                type="url"
                                                value={form.homeVideoUrl}
                                                disabled={!canManage}
                                                placeholder="https://www.youtube.com/watch?v=..."
                                                onChange={(event) => setField('homeVideoUrl', event.target.value)}
                                            />
                                        </div>
                                        {videoPreviewUrl ? (
                                            <iframe
                                                className="store-video-frame"
                                                src={videoPreviewUrl}
                                                title={t('storeVideo')}
                                                loading="lazy"
                                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                                                allowFullScreen
                                                referrerPolicy="strict-origin-when-cross-origin"
                                            />
                                        ) : (
                                            <p className="store-media-empty">{t('storeVideoPreview')}</p>
                                        )}
                                    </section>
                                </div>
                            </div>

                            {canManage ? (
                                <div className={dirty ? 'save-bar dirty' : 'save-bar'}>
                                    <span className="save-bar-status">
                                        <span className="save-bar-dot" aria-hidden="true" />
                                        {dirty ? t('storeUnsaved') : t('storeNoChanges')}
                                    </span>
                                    <div className="save-bar-actions">
                                        <button
                                            type="button"
                                            className="button secondary small"
                                            onClick={handleDiscard}
                                            disabled={!dirty || saving}
                                        >
                                            {t('discardChanges')}
                                        </button>
                                        <button
                                            type="button"
                                            className="button primary small"
                                            onClick={() => void handleSave()}
                                            disabled={!dirty || saving || uploadingLogo !== null}
                                        >
                                            {saving ? t('saving') : t('save')}
                                        </button>
                                    </div>
                                </div>
                            ) : null}
                        </>
                    )}
                </div>
            )}
        </>
    );
}
