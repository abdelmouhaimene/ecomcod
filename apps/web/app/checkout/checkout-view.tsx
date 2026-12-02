'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '../../context/auth-context';
import { useStore } from '../../context/store-context';
import type { DeliveryType, ShippingQuote } from '@repo/types';
import { catalogApi } from '../../lib/api';
import { checkoutError } from '../../lib/checkout-errors';
import { formatPrice } from '../../lib/catalog';
import { currentAttribution } from '../../lib/tracking/attribution';
import { trackEvent } from '../../lib/tracking/tracker';
import {
  communesForWilaya,
  fetchLocationData,
  localizedLocationName,
  normalizeAlgerianPhone,
  type CommuneOption,
  type WilayaOption,
} from '../../lib/locations';

interface DeliveryChoice {
  carrierCode: string;
  deliveryType: DeliveryType;
}

type QuoteState = 'idle' | 'loading' | 'ready' | 'error';

const quoteKey = (quote: Pick<ShippingQuote, 'carrierCode' | 'deliveryType'>) =>
  `${quote.carrierCode}:${quote.deliveryType}`;

/** Account full name -> first name + the rest as last name. */
function splitFullName(fullName: string): { first: string; last: string } {
  const [first = '', ...rest] = fullName.trim().split(/\s+/);
  return { first, last: rest.join(' ') };
}

/**
 * - `bag`: the regular products of the bag.
 * - `offer`: one limited offer on its own. Offers have their own rules (free
 *   shipping, free units, pack price) that must never spill onto bag items,
 *   so they are always ordered separately.
 */
export type CheckoutMode = 'bag' | 'offer';

export function CheckoutView({ mode }: { mode: CheckoutMode }) {
  const t = useTranslations('checkout');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const { user } = useAuth();
  const store = useStore();
  const isOfferCheckout = mode === 'offer';
  const { updateQuantity, removeFromCart } = store;

  // Each mode sees only its own lines; the rest of the page is shared.
  const cart = isOfferCheckout ? [] : store.cart;
  const appliedOffers = isOfferCheckout && store.offerCheckout ? [store.offerCheckout] : [];
  const subtotal = isOfferCheckout ? (store.offerCheckout?.total ?? 0) : store.subtotal;
  const totalCount = isOfferCheckout
    ? (store.offerCheckout?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0)
    : store.totalCount;
  const removeAppliedOffer = () => {
    store.clearOfferCheckout();
    router.push('/');
  };
  // After an order, only what was ordered is cleared.
  const clearCart = isOfferCheckout ? store.clearOfferCheckout : store.clearCart;

  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [quotes, setQuotes] = React.useState<ShippingQuote[]>([]);
  const [quoteState, setQuoteState] = React.useState<QuoteState>('idle');
  const [delivery, setDelivery] = React.useState<DeliveryChoice | null>(null);
  const [stopDeskId, setStopDeskId] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [wilayas, setWilayas] = React.useState<WilayaOption[]>([]);
  const [communes, setCommunes] = React.useState<CommuneOption[]>([]);
  const [wilayaCode, setWilayaCode] = React.useState('');
  const [communeCode, setCommuneCode] = React.useState('');
  const [locationDataError, setLocationDataError] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [isPlacingOrder, setIsPlacingOrder] = React.useState(false);

  const currency = tCommon('currency');

  // One InitiateCheckout per visit of this page with a non-empty order.
  const checkoutTracked = React.useRef(false);
  React.useEffect(() => {
    if (checkoutTracked.current || totalCount === 0) return;
    checkoutTracked.current = true;
    const contents = isOfferCheckout
      ? (store.offerCheckout?.items ?? []).map((item) => ({ id: item.productId, name: item.name, quantity: item.quantity, price: item.unitPrice }))
      : cart.map((item) => ({ id: item.productId, name: item.name, quantity: item.quantity, price: item.price }));
    trackEvent('InitiateCheckout', { value: subtotal, contents }, mode);
  }, [totalCount]);
  const fieldClass =
    'w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary-container disabled:opacity-60';

  React.useEffect(() => {
    let cancelled = false;

    void fetchLocationData()
      .then(({ wilayas: list, communes: towns }) => {
        if (cancelled) return;
        setWilayas(list);
        setCommunes(towns);
      })
      .catch(() => {
        if (!cancelled) setLocationDataError(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // The account supplies defaults; edits below belong to this order only.
  React.useEffect(() => {
    if (!user) return;
    if (user.fullName) {
      const { first, last } = splitFullName(user.fullName);
      setFirstName(first);
      setLastName(last);
    }
    if (user.phoneNumber) setPhone(user.phoneNumber);
    if (user.wilayaCode) setWilayaCode(user.wilayaCode);
    if (user.communeCode) setCommuneCode(user.communeCode);
  }, [user?.id]);

  const availableCommunes = React.useMemo(
    () => communesForWilaya(communes, wilayaCode, locale),
    [communes, locale, wilayaCode]
  );
  const selectedWilaya = wilayas.find((wilaya) => wilaya.code === wilayaCode) ?? null;
  const selectedCommune = availableCommunes.find((commune) => commune.code === communeCode) ?? null;

  // Every unit that will be shipped (free offer units too): drives weight fees.
  const bagUnits = React.useMemo(() => {
    const units = new Map<string, number>();
    for (const item of cart) units.set(item.skuId, (units.get(item.skuId) ?? 0) + item.quantity);
    for (const offer of appliedOffers) {
      for (const item of offer.items) {
        units.set(item.skuId, (units.get(item.skuId) ?? 0) + item.quantity);
      }
    }
    return [...units.entries()].map(([skuId, quantity]) => ({ skuId, quantity }));
  }, [cart, appliedOffers]);
  const bagKey = bagUnits.map((unit) => `${unit.skuId}x${unit.quantity}`).join(',');

  // Delivery options depend on the commune and the bag: every enabled carrier
  // is asked. The price shown is indicative; the API prices the order again.
  // A new destination resets the choice; a bag change only re-prices it.
  React.useEffect(() => {
    setDelivery(null);
    setStopDeskId('');
  }, [wilayaCode, communeCode]);

  React.useEffect(() => {
    if (!wilayaCode || !communeCode) {
      setQuotes([]);
      setQuoteState('idle');
      return;
    }
    let cancelled = false;
    setQuoteState('loading');
    void catalogApi
      .getShippingQuotes(wilayaCode, communeCode, bagUnits)
      .then((response) => {
        if (cancelled) return;
        setQuotes(response.quotes);
        setQuoteState('ready');
        // Keep the customer's choice when the bag changes; otherwise preselect
        // the cheapest option so the total is meaningful right away.
        setDelivery((current) => {
          if (current && response.quotes.some((quote) => quoteKey(quote) === quoteKey(current))) {
            return current;
          }
          const cheapest = response.quotes[0];
          return cheapest ? { carrierCode: cheapest.carrierCode, deliveryType: cheapest.deliveryType } : null;
        });
      })
      .catch(() => {
        if (cancelled) return;
        setQuotes([]);
        setQuoteState('error');
      });
    return () => {
      cancelled = true;
    };
    // bagKey stands for bagUnits: re-quote only when the units really change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wilayaCode, communeCode, bagKey]);

  const selectedQuote = delivery
    ? (quotes.find((quote) => quoteKey(quote) === quoteKey(delivery)) ?? null)
    : null;

  // A single agency needs no choice.
  React.useEffect(() => {
    const only = selectedQuote?.stopDesks.length === 1 ? selectedQuote.stopDesks[0] : undefined;
    if (selectedQuote?.deliveryType === 'STOP_DESK' && only) setStopDeskId(only.id);
  }, [selectedQuote]);

  const hasFreeShipping = appliedOffers.some((offer) => offer.freeShipping);
  const shippingCost = hasFreeShipping || !selectedQuote ? 0 : selectedQuote.price;
  const total = subtotal + shippingCost;

  // Buy-X-get-Y offers need their paid units in `items`; the API adds free and
  // pack lines itself from `offers`, so those lines are never sent as regular.
  const offerPaidItems = [
    ...appliedOffers
      .filter((offer) => offer.mode === 'SINGLE_PRODUCT')
      .flatMap((offer) =>
        offer.items
          .filter((item) => !item.isFree)
          .map((item) => ({ skuId: item.skuId, quantity: item.quantity }))
      )
      .reduce((map, item) => {
        map.set(item.skuId, (map.get(item.skuId) ?? 0) + item.quantity);
        return map;
      }, new Map<string, number>())
      .entries(),
  ].map(([skuId, quantity]) => ({ skuId, quantity }));

  const localizedError = (cause: unknown): string => {
    // The API's exact reason stays visible in the browser console.
    console.warn('Order refused:', cause);
    const { key, message } = checkoutError(cause);
    return key === 'errorWithMessage' ? t(key, { message: message ?? '' }) : t(key);
  };

  const handlePlaceOrder = async () => {
    if ((cart.length === 0 && appliedOffers.length === 0) || isPlacingOrder) return;

    const first = firstName.trim();
    const last = lastName.trim();
    const normalizedPhone = normalizeAlgerianPhone(phone);

    if (!first) {
      setError(t('firstNameRequired'));
      return;
    }
    if (!last) {
      setError(t('lastNameRequired'));
      return;
    }
    if (!normalizedPhone) {
      setError(t('phoneInvalid'));
      return;
    }
    if (!selectedWilaya) {
      setError(t('wilayaRequired'));
      return;
    }
    if (!selectedCommune) {
      setError(t('communeRequired'));
      return;
    }
    if (!selectedQuote) {
      setError(t('deliveryRequired'));
      return;
    }
    if (selectedQuote.deliveryType === 'STOP_DESK' && !stopDeskId) {
      setError(t('agencyRequired'));
      return;
    }

    setIsPlacingOrder(true);
    setError(null);

    try {
      const order = await catalogApi.createOrder({
        source: 'WEB',
        items: [
          ...cart.map((item) => ({ skuId: item.skuId, quantity: item.quantity })),
          ...offerPaidItems,
        ],
        // Only sent when the bag has offers: the API reads "no field" as none.
        ...(appliedOffers.length > 0 && {
          offers: appliedOffers.map((offer) => ({
            offerId: offer.offerId,
            times: offer.times,
            selections: offer.selections,
          })),
        }),
        customerFirstName: first,
        customerLastName: last,
        customerPhone: normalizedPhone,
        wilayaCode: selectedWilaya.code,
        wilayaName: localizedLocationName(selectedWilaya, locale),
        communeCode: selectedCommune.code,
        communeName: localizedLocationName(selectedCommune, locale),
        attribution: currentAttribution(),
        shipping: {
          carrierCode: selectedQuote.carrierCode,
          deliveryType: selectedQuote.deliveryType,
          stopDeskId: selectedQuote.deliveryType === 'STOP_DESK' ? stopDeskId : null,
        },
      });

      clearCart();
      const query = new URLSearchParams({ order: order.orderNumber, id: order.id });
      router.push(`/order-confirmation?${query.toString()}`);
    } catch (cause) {
      setError(localizedError(cause));
    } finally {
      setIsPlacingOrder(false);
    }
  };

  return (
    <div className="bg-background text-on-surface antialiased min-h-screen pb-36">
      <header className="sticky top-0 bg-surface/85 backdrop-blur-md border-b border-outline-variant/30">
        <div className="max-w-md mx-auto px-margin py-3 flex items-center justify-between">
          <Link
            href="/"
            className="p-1 -ml-1 text-on-surface-variant hover:text-primary transition-colors flex items-center justify-center rounded"
            aria-label={t('backToStore')}
          >
            <span className="material-symbols-outlined text-[20px]">arrow_back</span>
          </Link>
          <div className="text-center">
            <h1 className="font-label-caps text-label-caps tracking-widest text-primary font-bold uppercase">
              {isOfferCheckout ? t('offerOrder') : t('title')}
            </h1>
            <span className="font-label-caps text-[9px] text-on-surface-variant block -mt-0.5">
              {t('secureBadge')}
            </span>
          </div>
          <div className="w-6" />
        </div>
      </header>

      <main className="max-w-md mx-auto px-margin pt-4 space-y-5">
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-label-caps text-[11px] text-primary uppercase tracking-widest font-bold">
              {isOfferCheckout ? t('offerOrder') : t('itemsInBag')} ({totalCount})
            </h2>
            {!isOfferCheckout && (
              <Link
                href="/"
                className="font-label-caps text-[10px] text-outline hover:text-primary transition-colors"
              >
                {t('addItems')}
              </Link>
            )}
          </div>

          {cart.length === 0 && appliedOffers.length === 0 ? (
            <div className="p-8 text-center bg-surface-container-lowest rounded-xl subtle-hairline">
              <span className="material-symbols-outlined text-[36px] text-outline mb-2">
                shopping_bag
              </span>
              <p className="font-body-sm text-secondary">
                {isOfferCheckout ? t('noOfferSelected') : t('emptyBag')}
              </p>
              <Link
                href="/"
                className="mt-4 inline-block px-4 py-2 bg-on-surface text-surface-container-lowest rounded-lg font-label-caps text-[11px] font-semibold"
              >
                {t('browseAtelier')}
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              {cart.map((item) => (
                <article
                  key={item.skuId}
                  className="bg-surface-container-lowest rounded-xl p-3 subtle-hairline flex gap-3 items-center justify-between"
                >
                  <div className="w-16 h-16 rounded-lg bg-surface-container-low p-1 subtle-hairline flex-shrink-0 flex items-center justify-center">
                    {item.image ? (
                      <img loading="lazy" decoding="async" src={item.image} alt={item.name} className="w-full h-full object-contain" />
                    ) : (
                      <span className="material-symbols-outlined text-[24px] text-outline">
                        image
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <h3 className="font-title-md text-[13px] font-semibold text-on-surface truncate">
                      {item.name}
                    </h3>
                    <p className="font-label-caps text-[10px] text-secondary mt-0.5">
                      {item.material}
                    </p>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="font-label-numeric text-[13px] font-bold text-on-surface">
                        {formatPrice(item.price, currency)}
                      </span>
                      {item.originalPrice && (
                        <span className="font-label-numeric text-[11px] text-outline line-through">
                          {formatPrice(item.originalPrice, currency)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col items-end space-y-1.5 flex-shrink-0">
                    <button
                      onClick={() => removeFromCart(item.skuId)}
                      className="text-outline hover:text-error transition-colors p-0.5"
                      aria-label={t('removeItem', { name: item.name })}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[15px]">delete</span>
                    </button>
                    <div className="flex items-center space-x-1.5 bg-surface-container-low rounded-md px-1.5 py-0.5 subtle-hairline">
                      <button
                        onClick={() => updateQuantity(item.skuId, -1)}
                        className="text-secondary hover:text-on-surface text-[14px] leading-none px-1"
                        type="button"
                        aria-label={t('decreaseQuantity', { name: item.name })}
                      >
                        -
                      </button>
                      <span className="font-label-numeric text-[11px] font-bold px-1 text-on-surface">
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => updateQuantity(item.skuId, 1)}
                        className="text-secondary hover:text-on-surface text-[14px] leading-none px-1"
                        type="button"
                        aria-label={t('increaseQuantity', { name: item.name })}
                      >
                        +
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {appliedOffers.length > 0 && (
          <section className="space-y-2">
            {!isOfferCheckout && (
              <h2 className="font-label-caps text-[11px] text-primary uppercase tracking-widest font-bold">
                {t('offersInBag')}
              </h2>
            )}
            <div className="space-y-2.5">
              {appliedOffers.map((offer) => (
                <article
                  key={offer.id}
                  className="bg-surface-container-lowest rounded-xl p-3 subtle-hairline border border-primary-container/30 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-title-md text-[13px] font-semibold text-on-surface truncate">
                        {offer.name}
                      </h3>
                      <p className="font-label-caps text-[9px] text-primary uppercase tracking-wider">
                        {t('offerPrice')}
                      </p>
                    </div>
                    <button
                      onClick={() => removeAppliedOffer()}
                      className="text-outline hover:text-error transition-colors p-0.5"
                      type="button"
                      aria-label={t('removeOffer', { name: offer.name })}
                    >
                      <span className="material-symbols-outlined text-[15px]">delete</span>
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {offer.items.map((item, index) => (
                      <div key={`${item.skuId}-${index}`} className="flex items-center gap-2">
                        {item.image ? (
                          <img loading="lazy" decoding="async"
                            src={item.image}
                            alt={item.name}
                            className="w-8 h-8 rounded object-contain bg-surface-container-low flex-shrink-0"
                          />
                        ) : (
                          <span className="w-8 h-8 rounded bg-surface-container-low flex items-center justify-center flex-shrink-0">
                            <span className="material-symbols-outlined text-[14px] text-outline">image</span>
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-body-sm text-[11px] text-on-surface truncate">
                            {item.name}
                          </p>
                          <p className="font-label-caps text-[9px] text-secondary">
                            {item.material}
                          </p>
                        </div>
                        <span className="font-label-numeric text-[10px] text-secondary whitespace-nowrap">
                          {item.quantity} × {formatPrice(item.unitPrice, currency)}
                        </span>
                        {item.isFree && (
                          <span className="px-1.5 py-0.5 rounded bg-primary-fixed text-on-primary-fixed font-label-caps text-[9px] font-bold">
                            {t('freeUnit')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between items-baseline pt-1 border-t border-outline-variant/30">
                    <span className="font-label-caps text-[10px] text-secondary uppercase tracking-wider">
                      {t('offerTotal')}
                    </span>
                    <strong className="font-label-numeric text-[13px] text-on-surface">
                      {formatPrice(offer.total, currency)}
                    </strong>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        <section className="p-3.5 rounded-xl bg-surface-container-low border border-primary-container/40 flex items-start space-x-3 gold-glow-subtle">
          <span className="material-symbols-outlined text-primary text-[22px] mt-0.5">
            inventory_2
          </span>
          <div>
            <h4 className="font-label-caps text-[11px] font-bold text-on-surface uppercase tracking-wider">
              {t('packagingTitle')}
            </h4>
            <p className="font-body-sm text-[11px] text-secondary mt-0.5">
              {t('packagingDesc')}
            </p>
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="font-label-caps text-[11px] text-primary uppercase tracking-widest font-bold">
            {t('customerDetails')}
          </h3>
          <div className="bg-surface-container-lowest rounded-xl subtle-hairline p-3 space-y-2.5">
            <p className="font-body-sm text-[11px] text-secondary">{t('customerDetailsDesc')}</p>
            <p className="font-body-sm text-[10px] text-outline">{t('checkoutOnlyHint')}</p>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="font-label-caps text-[10px] text-on-surface uppercase tracking-wider">
                  {t('firstName')}
                </span>
                <input
                  type="text"
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  placeholder={t('firstNamePlaceholder')}
                  autoComplete="given-name"
                  disabled={isPlacingOrder}
                  className={fieldClass}
                />
              </label>
              <label className="block space-y-1">
                <span className="font-label-caps text-[10px] text-on-surface uppercase tracking-wider">
                  {t('lastName')}
                </span>
                <input
                  type="text"
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  placeholder={t('lastNamePlaceholder')}
                  autoComplete="family-name"
                  disabled={isPlacingOrder}
                  className={fieldClass}
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-label-caps text-[10px] text-on-surface uppercase tracking-wider">
                {t('phone')}
              </span>
              <input
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder={t('phonePlaceholder')}
                autoComplete="tel"
                disabled={isPlacingOrder}
                className={fieldClass}
              />
              <span className="block font-body-sm text-[9px] text-outline">{t('phoneHint')}</span>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="font-label-caps text-[10px] text-on-surface uppercase tracking-wider">
                  {t('wilaya')}
                </span>
                <select
                  value={wilayaCode}
                  onChange={(event) => {
                    setWilayaCode(event.target.value);
                    setCommuneCode('');
                  }}
                  disabled={isPlacingOrder || wilayas.length === 0}
                  autoComplete="address-level1"
                  className={fieldClass}
                >
                  <option value="">{t('selectWilaya')}</option>
                  {wilayas.map((wilaya) => (
                    <option key={wilaya.code} value={wilaya.code}>
                      {localizedLocationName(wilaya, locale)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-label-caps text-[10px] text-on-surface uppercase tracking-wider">
                  {t('commune')}
                </span>
                <select
                  value={communeCode}
                  onChange={(event) => setCommuneCode(event.target.value)}
                  disabled={isPlacingOrder || availableCommunes.length === 0}
                  autoComplete="address-level2"
                  className={fieldClass}
                >
                  <option value="">{t('selectCommune')}</option>
                  {availableCommunes.map((commune) => (
                    <option key={commune.code} value={commune.code}>
                      {localizedLocationName(commune, locale)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {locationDataError && (
              <p className="font-body-sm text-[10px] text-error">{t('locationUnavailable')}</p>
            )}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="font-label-caps text-[11px] text-primary uppercase tracking-widest font-bold">
            {t('shippingMethod')}
          </h3>
          {quoteState === 'idle' && (
            <p className="font-body-sm text-[11px] text-secondary">{t('deliveryChooseCommune')}</p>
          )}
          {quoteState === 'loading' && (
            <p className="font-body-sm text-[11px] text-secondary" role="status">
              {t('deliveryLoading')}
            </p>
          )}
          {quoteState === 'error' && (
            <p className="font-body-sm text-[11px] text-error" role="alert">
              {t('deliveryError')}
            </p>
          )}
          {quoteState === 'ready' && quotes.length === 0 && (
            <p className="font-body-sm text-[11px] text-error">{t('deliveryNone')}</p>
          )}
          {quoteState === 'ready' && quotes.length > 0 && (
            <div className="space-y-2" role="radiogroup" aria-label={t('shippingMethod')}>
              {quotes.map((quote) => {
                const selected = delivery !== null && quoteKey(quote) === quoteKey(delivery);
                const isDesk = quote.deliveryType === 'STOP_DESK';
                return (
                  <button
                    key={quoteKey(quote)}
                    onClick={() => {
                      setDelivery({ carrierCode: quote.carrierCode, deliveryType: quote.deliveryType });
                      setStopDeskId('');
                    }}
                    role="radio"
                    aria-checked={selected}
                    disabled={isPlacingOrder}
                    className={`w-full p-3 rounded-xl text-left flex items-center justify-between transition-all ${
                      selected
                        ? 'bg-surface-container-lowest border-2 border-primary-container shadow-sm'
                        : 'bg-surface-container-lowest subtle-hairline hover:border-outline'
                    }`}
                    type="button"
                  >
                    <div className="flex items-center space-x-2.5">
                      <span className="material-symbols-outlined text-primary text-[20px]">
                        {isDesk ? 'storefront' : 'local_shipping'}
                      </span>
                      <div>
                        <p className="font-title-md text-[13px] font-semibold text-on-surface">
                          {quote.carrierName}
                        </p>
                        <p className="font-body-sm text-[11px] text-secondary">
                          {isDesk
                            ? t('stopDeskDesc', { count: quote.stopDesks.length })
                            : t('homeDeliveryDesc')}
                        </p>
                      </div>
                    </div>
                    <span className="font-label-numeric text-[12px] font-bold text-on-surface">
                      {hasFreeShipping ? t('free') : formatPrice(quote.price, currency)}
                    </span>
                  </button>
                );
              })}

              {selectedQuote?.deliveryType === 'STOP_DESK' && (
                <label className="block space-y-1 pt-1">
                  <span className="font-label-caps text-[10px] text-on-surface uppercase tracking-wider">
                    {t('chooseAgency')}
                  </span>
                  <select
                    value={stopDeskId}
                    onChange={(event) => setStopDeskId(event.target.value)}
                    disabled={isPlacingOrder}
                    className={fieldClass}
                  >
                    <option value="">{t('selectAgency')}</option>
                    {selectedQuote.stopDesks.map((desk) => (
                      <option key={desk.id} value={desk.id}>
                        {desk.name.trim()}
                        {desk.address ? ` · ${desk.address}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </section>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-error/10 border border-error/40 text-error font-body-sm text-[12px]"
          >
            {error}
          </div>
        )}

        <section className="bg-surface-container-lowest rounded-xl p-4 subtle-hairline space-y-2.5">
          <h3 className="font-label-caps text-[11px] text-primary uppercase tracking-widest font-bold pb-1 border-b border-outline-variant/20">
            {t('orderSummary')}
          </h3>
          <div className="flex justify-between text-xs text-secondary">
            <span>{t('subtotal')}</span>
            <span className="font-label-numeric text-on-surface font-semibold">
              {formatPrice(subtotal, currency)}
            </span>
          </div>
          <div className="flex justify-between text-xs text-secondary">
            <span>{t('shipping')}</span>
            <span className="font-label-numeric text-on-surface font-semibold">
              {!selectedQuote
                ? t('shippingPending')
                : shippingCost === 0
                  ? t('complimentary')
                  : formatPrice(shippingCost, currency)}
            </span>
          </div>
          <div className="pt-2 border-t border-outline-variant/30 flex justify-between items-baseline">
            <span className="font-label-caps text-[11px] uppercase tracking-wider font-bold text-on-surface">
              {t('total')}
            </span>
            <span className="font-headline-sm text-headline-sm font-bold text-on-surface">
              {formatPrice(total, currency)}
            </span>
          </div>
        </section>
      </main>

      <aside className="fixed bottom-0 inset-x-0 z-40 bg-surface-container-lowest/95 dark:bg-inverse-surface/95 backdrop-blur-md border-t border-outline-variant/30 py-3.5 px-margin shadow-2xl">
        <div className="max-w-md mx-auto flex items-center justify-between gap-4">
          <div>
            <span className="font-label-caps text-[10px] text-outline uppercase block">
              {t('finalValuation')}
            </span>
            <span className="font-headline-sm text-title-md font-bold text-on-surface">
              {formatPrice(total, currency)}
            </span>
          </div>
          <button
            onClick={() => void handlePlaceOrder()}
            disabled={(cart.length === 0 && appliedOffers.length === 0) || isPlacingOrder}
            className="flex-1 py-3 px-5 rounded-lg bg-on-surface text-surface-container-lowest border border-primary-container/60 font-label-caps text-[11px] font-bold tracking-wider flex items-center justify-center space-x-2 gold-glow-interactive active:scale-95 transition-all hover:bg-primary disabled:opacity-50 disabled:pointer-events-none"
            type="button"
          >
            <span>{isPlacingOrder ? t('placingOrder') : t('placeOrder')}</span>
            <span className="material-symbols-outlined text-[16px] text-primary-fixed-dim">
              lock
            </span>
          </button>
        </div>
      </aside>
    </div>
  );
}
