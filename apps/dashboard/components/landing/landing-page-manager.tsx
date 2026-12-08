'use client';

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
    LANDING_SLUG_MAX_LENGTH,
    LANDING_SLUG_PATTERN,
    MAX_LANDING_IMAGES,
    isReservedLandingSlug,
    type LandingPagePayload,
    type LandingTargetType,
    type PublicLandingPage,
    type PublicOffer,
    type PublicProduct,
} from '@repo/types';
import { AdminApiError, adminApi, resolveMediaUrl } from '../../lib/admin-api';
import { useDashboard } from '../providers/dashboard-provider';

interface LandingForm {
    title: string;
    slug: string;
    targetType: LandingTargetType;
    productId: string;
    offerId: string;
    images: string[];
    isActive: boolean;
}

function emptyForm(): LandingForm {
    return {
        title: '',
        slug: '',
        targetType: 'PRODUCT',
        productId: '',
        offerId: '',
        images: [],
        isActive: true,
    };
}

function formFromPage(page: PublicLandingPage): LandingForm {
    return {
        title: page.title,
        slug: page.slug,
        targetType: page.targetType,
        productId: page.productId ?? '',
        offerId: page.offerId ?? '',
        images: [...page.images],
        isActive: page.isActive,
    };
}

/** "Buy T-Shirt Été!" -> "buy-t-shirt-ete". */
function slugify(value: string): string {
    return value
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, LANDING_SLUG_MAX_LENGTH)
        .replace(/-+$/g, '');
}

function apiMessage(caught: unknown, fallback: string): string {
    return caught instanceof AdminApiError ? caught.message : fallback;
}

/** Store management tab; the page itself is limited to system and managers. */
export function LandingPageManager(): React.JSX.Element {
    const { t } = useDashboard();

    const [pages, setPages] = useState<PublicLandingPage[]>([]);
    const [products, setProducts] = useState<PublicProduct[]>([]);
    const [offers, setOffers] = useState<PublicOffer[]>([]);
    const [storeUrl, setStoreUrl] = useState('');
    const [loading, setLoading] = useState(true);
    const [listError, setListError] = useState<string | null>(null);

    /** `null`: form closed; `'new'`: creating; otherwise the edited page id. */
    const [editing, setEditing] = useState<string | null>(null);
    const [form, setForm] = useState<LandingForm>(emptyForm);
    const [slugTouched, setSlugTouched] = useState(false);
    const [imageUrl, setImageUrl] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [confirmId, setConfirmId] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setListError(null);
        try {
            const [nextPages, nextProducts, nextOffers, store] = await Promise.all([
                adminApi.listLandingPages(),
                adminApi.listProducts(),
                adminApi.listOffers(),
                // The full link is a convenience: a missing store record is not an error.
                adminApi.getStore().catch(() => null),
            ]);
            setPages(nextPages);
            setProducts(nextProducts);
            setOffers(nextOffers);
            setStoreUrl((store?.website ?? '').trim().replace(/\/+$/, ''));
        } catch (caught) {
            setListError(apiMessage(caught, t('landingLoadError')));
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        void load();
    }, [load]);

    const productNames = useMemo(() => new Map(products.map((item) => [item.id, item.name])), [products]);
    const offerNames = useMemo(() => new Map(offers.map((item) => [item.id, item.name])), [offers]);

    const pageUrl = (slug: string): string => `${storeUrl}/${slug}`;

    const targetLabel = (page: PublicLandingPage): string | null => {
        const name =
            page.targetType === 'PRODUCT'
                ? page.productId && productNames.get(page.productId)
                : page.offerId && offerNames.get(page.offerId);
        return name || null;
    };

    const openForm = (page?: PublicLandingPage) => {
        setForm(page ? formFromPage(page) : emptyForm());
        setSlugTouched(Boolean(page));
        setEditing(page ? page.id : 'new');
        setImageUrl('');
        setFormError(null);
        setNotice(null);
    };

    const closeForm = () => {
        setEditing(null);
        setFormError(null);
    };

    const update = <K extends keyof LandingForm>(key: K, value: LandingForm[K]) =>
        setForm((current) => ({ ...current, [key]: value }));

    const handleTitle = (value: string) =>
        setForm((current) => ({
            ...current,
            title: value,
            // Suggest a link from the title until the admin types one.
            slug: slugTouched ? current.slug : slugify(value),
        }));

    const addImages = (urls: string[]) =>
        setForm((current) => ({
            ...current,
            images: [...current.images, ...urls].slice(0, MAX_LANDING_IMAGES),
        }));

    const moveImage = (index: number, delta: -1 | 1) =>
        setForm((current) => {
            const target = index + delta;
            if (target < 0 || target >= current.images.length) return current;
            const images = [...current.images];
            [images[index], images[target]] = [images[target]!, images[index]!];
            return { ...current, images };
        });

    const removeImage = (index: number) =>
        setForm((current) => ({ ...current, images: current.images.filter((_, i) => i !== index) }));

    const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = '';
        if (files.length === 0) return;

        setFormError(null);
        setUploading(true);
        try {
            // One at a time keeps the chosen order and the server load low.
            for (const file of files) {
                const { url } = await adminApi.uploadImage(file, 'landing');
                addImages([url]);
            }
        } catch (caught) {
            setFormError(apiMessage(caught, t('landingImageError')));
        } finally {
            setUploading(false);
        }
    };

    const handleAddUrl = () => {
        const url = imageUrl.trim();
        if (!url) return;
        addImages([url]);
        setImageUrl('');
    };

    const handleSave = async () => {
        setFormError(null);
        setNotice(null);

        const slug = form.slug.trim().toLowerCase();
        const targetId = form.targetType === 'PRODUCT' ? form.productId : form.offerId;
        if (!form.title.trim()) return setFormError(t('landingTitleRequired'));
        if (!LANDING_SLUG_PATTERN.test(slug)) return setFormError(t('landingSlugInvalid'));
        if (isReservedLandingSlug(slug)) return setFormError(t('landingSlugReserved'));
        if (!targetId) return setFormError(t('landingTargetRequired'));
        if (form.images.length === 0) return setFormError(t('landingImagesRequired'));
        if (form.images.length > MAX_LANDING_IMAGES) return setFormError(t('landingImagesTooMany'));

        const payload: LandingPagePayload = {
            title: form.title.trim(),
            slug,
            targetType: form.targetType,
            productId: form.targetType === 'PRODUCT' ? targetId : null,
            offerId: form.targetType === 'OFFER' ? targetId : null,
            images: form.images,
            isActive: form.isActive,
        };

        setSaving(true);
        try {
            if (editing && editing !== 'new') {
                const saved = await adminApi.updateLandingPage(editing, payload);
                setPages((current) => current.map((page) => (page.id === saved.id ? saved : page)));
                setNotice(t('landingUpdated'));
            } else {
                const saved = await adminApi.createLandingPage(payload);
                setPages((current) => [saved, ...current]);
                setNotice(t('landingCreated'));
            }
            setEditing(null);
        } catch (caught) {
            setFormError(apiMessage(caught, t('landingSaveError')));
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (page: PublicLandingPage) => {
        setFormError(null);
        setNotice(null);
        setDeletingId(page.id);
        try {
            await adminApi.removeLandingPage(page.id);
            setPages((current) => current.filter((item) => item.id !== page.id));
            setConfirmId(null);
            if (editing === page.id) setEditing(null);
            setNotice(t('landingDeleted'));
        } catch (caught) {
            setFormError(apiMessage(caught, t('landingDeleteError')));
        } finally {
            setDeletingId(null);
        }
    };

    const busy = saving || uploading;

    return (
        <>
            <header className="page-heading toolbar">
                <div>
                    <h2 className="section-title">{t('landingTitle')}</h2>
                    <p className="page-subtitle">{t('landingSubtitle')}</p>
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
                    {editing === null ? (
                        <button type="button" className="button primary small" onClick={() => openForm()}>
                            {t('landingNew')}
                        </button>
                    ) : null}
                </div>
            </header>

            {notice ? (
                <p className="notice success" role="status">
                    {notice}
                </p>
            ) : null}
            {formError && editing === null ? (
                <p className="notice error" role="alert">
                    {formError}
                </p>
            ) : null}

            {editing !== null ? (
                <section className="section-card" aria-labelledby="landing-form-title">
                    <h3 className="section-title" id="landing-form-title">
                        {editing === 'new' ? t('landingNew') : t('landingEdit')}
                    </h3>
                    <div className="form-stack compact">
                        <div className="form-grid two">
                            <div className="field">
                                <label className="field-label" htmlFor="landing-title">
                                    {t('landingName')}
                                </label>
                                <p className="field-hint">{t('landingNameHint')}</p>
                                <input
                                    id="landing-title"
                                    className="field-input"
                                    value={form.title}
                                    maxLength={150}
                                    onChange={(event) => handleTitle(event.target.value)}
                                    autoComplete="off"
                                />
                            </div>
                            <div className="field">
                                <label className="field-label" htmlFor="landing-slug">
                                    {t('landingSlug')}
                                </label>
                                <p className="field-hint">{t('landingSlugHint')}</p>
                                <div className="landing-slug-input">
                                    <span className="landing-slug-prefix" dir="ltr">
                                        {storeUrl || ''}/
                                    </span>
                                    <input
                                        id="landing-slug"
                                        className="field-input"
                                        dir="ltr"
                                        value={form.slug}
                                        maxLength={LANDING_SLUG_MAX_LENGTH}
                                        placeholder="buytshirt"
                                        onChange={(event) => {
                                            setSlugTouched(true);
                                            update('slug', event.target.value.toLowerCase().replace(/\s+/g, '-'));
                                        }}
                                        autoComplete="off"
                                        spellCheck={false}
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="form-grid two">
                            <div className="field">
                                <label className="field-label" htmlFor="landing-target-type">
                                    {t('landingTarget')}
                                </label>
                                <select
                                    id="landing-target-type"
                                    className="field-input"
                                    value={form.targetType}
                                    onChange={(event) =>
                                        update('targetType', event.target.value as LandingTargetType)
                                    }
                                >
                                    <option value="PRODUCT">{t('landingTargetProduct')}</option>
                                    <option value="OFFER">{t('landingTargetOffer')}</option>
                                </select>
                            </div>
                            <div className="field">
                                <label className="field-label" htmlFor="landing-target">
                                    {form.targetType === 'PRODUCT'
                                        ? t('landingChooseProduct')
                                        : t('landingChooseOffer')}
                                </label>
                                {form.targetType === 'PRODUCT' ? (
                                    <select
                                        id="landing-target"
                                        className="field-input"
                                        value={form.productId}
                                        onChange={(event) => update('productId', event.target.value)}
                                    >
                                        <option value="">{t('landingChooseProduct')}</option>
                                        {products.map((product) => (
                                            <option key={product.id} value={product.id}>
                                                {product.name}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <select
                                        id="landing-target"
                                        className="field-input"
                                        value={form.offerId}
                                        onChange={(event) => update('offerId', event.target.value)}
                                    >
                                        <option value="">{t('landingChooseOffer')}</option>
                                        {offers.map((offer) => (
                                            <option key={offer.id} value={offer.id}>
                                                {offer.name}
                                                {offer.isActive ? '' : ` (${t('landingInactive')})`}
                                            </option>
                                        ))}
                                    </select>
                                )}
                            </div>
                        </div>

                        <div className="field">
                            <span className="field-label" id="landing-images-label">
                                {t('landingImages')} ({form.images.length}/{MAX_LANDING_IMAGES})
                            </span>
                            <p className="field-hint">{t('landingImagesHint')}</p>

                            {form.images.length === 0 ? (
                                <p className="muted">{t('landingNoImages')}</p>
                            ) : (
                                <ol className="landing-image-strip" aria-labelledby="landing-images-label">
                                    {form.images.map((image, index) => (
                                        <li key={`${image}-${index}`} className="landing-image-item">
                                            <span className="landing-image-index">{index + 1}</span>
                                            <img src={resolveMediaUrl(image)} alt="" />
                                            <div className="landing-image-actions">
                                                <button
                                                    type="button"
                                                    className="button secondary small"
                                                    onClick={() => moveImage(index, -1)}
                                                    disabled={index === 0}
                                                    aria-label={t('landingMoveUp')}
                                                    title={t('landingMoveUp')}
                                                >
                                                    ↑
                                                </button>
                                                <button
                                                    type="button"
                                                    className="button secondary small"
                                                    onClick={() => moveImage(index, 1)}
                                                    disabled={index === form.images.length - 1}
                                                    aria-label={t('landingMoveDown')}
                                                    title={t('landingMoveDown')}
                                                >
                                                    ↓
                                                </button>
                                                <button
                                                    type="button"
                                                    className="button danger small"
                                                    onClick={() => removeImage(index)}
                                                    aria-label={t('landingRemoveImage')}
                                                    title={t('landingRemoveImage')}
                                                >
                                                    ×
                                                </button>
                                            </div>
                                        </li>
                                    ))}
                                </ol>
                            )}

                            <div className="landing-image-add">
                                <label
                                    className={`button secondary small${uploading ? ' disabled' : ''}`}
                                    htmlFor="landing-image-files"
                                >
                                    {uploading ? t('uploading') : t('landingUploadImages')}
                                </label>
                                <input
                                    id="landing-image-files"
                                    className="sr-only"
                                    type="file"
                                    multiple
                                    accept="image/png,image/jpeg,image/webp,image/gif"
                                    aria-label={t('landingUploadImages')}
                                    disabled={busy || form.images.length >= MAX_LANDING_IMAGES}
                                    onChange={(event) => void handleUpload(event)}
                                />
                                <input
                                    className="field-input"
                                    value={imageUrl}
                                    placeholder="https://..."
                                    aria-label={t('landingAddImageUrl')}
                                    dir="ltr"
                                    onChange={(event) => setImageUrl(event.target.value)}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter') {
                                            event.preventDefault();
                                            handleAddUrl();
                                        }
                                    }}
                                />
                                <button
                                    type="button"
                                    className="button secondary small"
                                    onClick={handleAddUrl}
                                    disabled={!imageUrl.trim() || form.images.length >= MAX_LANDING_IMAGES}
                                >
                                    {t('landingAddImageUrl')}
                                </button>
                            </div>
                        </div>

                        <label className="checkbox-field">
                            <input
                                type="checkbox"
                                checked={form.isActive}
                                onChange={(event) => update('isActive', event.target.checked)}
                            />
                            {t('landingActiveLabel')}
                        </label>

                        {formError ? (
                            <p className="notice error" role="alert">
                                {formError}
                            </p>
                        ) : null}

                        <div className="form-actions">
                            <button type="button" className="button secondary" onClick={closeForm} disabled={saving}>
                                {t('cancel')}
                            </button>
                            <button
                                type="button"
                                className="button primary"
                                onClick={() => void handleSave()}
                                disabled={busy}
                            >
                                {saving ? t('saving') : t('save')}
                            </button>
                        </div>
                    </div>
                </section>
            ) : null}

            <section className="section-card table-card" aria-label={t('landingTitle')}>
                {!storeUrl && !loading && !listError ? (
                    <p className="field-hint">{t('landingNoWebsite')}</p>
                ) : null}
                {loading ? (
                    <div className="center-state">
                        <span className="state-spinner" aria-hidden="true" />
                        <p className="state-text">{t('landingLoading')}</p>
                    </div>
                ) : listError ? (
                    <div className="empty-state">
                        <p className="state-text">{listError}</p>
                        <button type="button" className="button secondary small" onClick={() => void load()}>
                            {t('retry')}
                        </button>
                    </div>
                ) : pages.length === 0 ? (
                    <div className="empty-state">
                        <p className="state-text">{t('landingEmpty')}</p>
                    </div>
                ) : (
                    <div className="table-scroll">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th scope="col">{t('landingImages')}</th>
                                    <th scope="col">{t('landingName')}</th>
                                    <th scope="col">{t('landingSlug')}</th>
                                    <th scope="col">{t('landingTarget')}</th>
                                    <th scope="col">{t('status')}</th>
                                    <th scope="col">{t('actions')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pages.map((page) => {
                                    const target = targetLabel(page);
                                    return (
                                        <tr key={page.id}>
                                            <td>
                                                {page.images[0] ? (
                                                    <img
                                                        className="gallery-thumb"
                                                        src={resolveMediaUrl(page.images[0])}
                                                        alt=""
                                                    />
                                                ) : null}
                                                <span className="muted landing-image-count">
                                                    {page.images.length}
                                                </span>
                                            </td>
                                            <td>{page.title}</td>
                                            <td dir="ltr">
                                                {storeUrl ? (
                                                    <a
                                                        href={pageUrl(page.slug)}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                    >
                                                        /{page.slug}
                                                    </a>
                                                ) : (
                                                    `/${page.slug}`
                                                )}
                                            </td>
                                            <td>
                                                <span className="muted">
                                                    {page.targetType === 'PRODUCT'
                                                        ? t('landingTargetProduct')
                                                        : t('landingTargetOffer')}
                                                    {': '}
                                                </span>
                                                {target ?? (
                                                    <span className="badge inactive">
                                                        {t('landingTargetMissing')}
                                                    </span>
                                                )}
                                            </td>
                                            <td>
                                                <span className={`badge ${page.isActive ? 'active' : 'inactive'}`}>
                                                    {page.isActive ? t('landingActive') : t('landingInactive')}
                                                </span>
                                            </td>
                                            <td>
                                                {confirmId === page.id ? (
                                                    <div className="inline-confirm">
                                                        <span className="confirm-text">
                                                            {t('landingConfirmDelete')}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="button danger small"
                                                            onClick={() => void handleDelete(page)}
                                                            disabled={deletingId === page.id}
                                                        >
                                                            {deletingId === page.id ? t('deleting') : t('delete')}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="button secondary small"
                                                            onClick={() => setConfirmId(null)}
                                                        >
                                                            {t('cancel')}
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="table-actions">
                                                        <button
                                                            type="button"
                                                            className="button secondary small"
                                                            onClick={() => openForm(page)}
                                                        >
                                                            {t('edit')}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="button danger small"
                                                            onClick={() => setConfirmId(page.id)}
                                                        >
                                                            {t('delete')}
                                                        </button>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </>
    );
}
