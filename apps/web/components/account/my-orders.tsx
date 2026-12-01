'use client';

import * as React from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { ORDER_PENDING_STATUSES, type OrderStatus, type PublicOrder } from '@repo/types';
import { ApiError, apiFetch } from '../../lib/api';
import { formatPrice } from '../../lib/catalog';

const STATUS_TONE: Record<OrderStatus, string> = {
  NEW: 'bg-primary-container/30 text-on-surface',
  NO_ANSWER: 'bg-primary-container/30 text-on-surface',
  POSTPONED: 'bg-primary-container/30 text-on-surface',
  CONFIRMED: 'bg-primary-container/50 text-on-surface',
  SHIPPED: 'bg-primary-container/50 text-on-surface',
  DELIVERED: 'bg-primary text-on-primary',
  RETURNED: 'bg-error/15 text-error',
  CANCELLED: 'bg-surface-container-high text-on-surface-variant',
  COMPLETED: 'bg-primary text-on-primary',
};

/** The signed-in customer's own orders, with a cancel option until confirmation. */
export function MyOrders() {
  const t = useTranslations('myOrders');
  const tStatus = useTranslations('orderStatus');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const [orders, setOrders] = React.useState<PublicOrder[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      setOrders(await apiFetch<PublicOrder[]>('/v1/orders/mine'));
    } catch {
      setError(t('loadError'));
    }
  }, [t]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const cancel = async (order: PublicOrder) => {
    if (!window.confirm(t('cancelConfirm', { number: order.orderNumber }))) return;
    setBusyId(order.id);
    setError(null);
    try {
      const updated = await apiFetch<PublicOrder>(`/v1/orders/${order.id}/cancel`, { method: 'POST' });
      setOrders((current) => current?.map((item) => (item.id === updated.id ? updated : item)) ?? null);
    } catch (cause) {
      setError(cause instanceof ApiError && cause.message ? cause.message : t('cancelError'));
    } finally {
      setBusyId(null);
    }
  };

  const currency = tCommon('currency');

  return (
    <div className="mt-8 border-t border-outline-variant/30 pt-6">
      <h2 className="font-headline-md text-[18px] text-on-surface">{t('title')}</h2>
      <p className="mt-1 mb-4 font-body-sm text-[12px] text-on-surface-variant">{t('subtitle')}</p>

      {error && (
        <p role="alert" className="mb-3 rounded-lg border border-error/40 bg-error/10 p-3 font-body-sm text-[12px] text-error">
          {error}
        </p>
      )}

      {orders === null && !error ? (
        <p className="font-body-sm text-[12px] text-on-surface-variant">{t('loading')}</p>
      ) : orders && orders.length === 0 ? (
        <p className="font-body-sm text-[12px] text-on-surface-variant">
          {t('empty')}{' '}
          <Link href="/" className="text-primary hover:underline">
            {t('shop')}
          </Link>
        </p>
      ) : (
        <ul className="space-y-3">
          {orders?.map((order) => {
            const units = order.items.reduce((sum, item) => sum + item.quantity, 0);
            return (
              <li key={order.id} className="rounded-lg border border-outline-variant/40 bg-surface-container-low p-3 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-label-caps text-[11px] font-bold tracking-wider text-on-surface">{order.orderNumber}</p>
                    <p className="font-body-sm text-[11px] text-on-surface-variant">
                      {new Date(order.createdAt).toLocaleDateString(locale)} · {t('units', { count: units })}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 font-label-caps text-[10px] font-semibold ${STATUS_TONE[order.status]}`}>
                    {tStatus(order.status)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 font-body-sm text-[12px]">
                  <span className="text-on-surface-variant">
                    {order.shippingCarrierName ?? ''}
                    {order.trackingNumber ? ` · ${t('tracking')} ${order.trackingNumber}` : ''}
                  </span>
                  <span className="font-label-numeric font-bold text-on-surface">{formatPrice(order.total, currency)}</span>
                </div>
                <div className="flex items-center gap-4">
                  <Link
                    href={`/order-confirmation?${new URLSearchParams({ id: order.id, order: order.orderNumber }).toString()}`}
                    className="font-label-caps text-[10px] uppercase tracking-[0.14em] text-primary hover:underline"
                  >
                    {t('details')}
                  </Link>
                  {ORDER_PENDING_STATUSES.includes(order.status) && (
                    <button
                      type="button"
                      disabled={busyId === order.id}
                      onClick={() => void cancel(order)}
                      className="font-label-caps text-[10px] uppercase tracking-[0.14em] text-error hover:underline disabled:opacity-50"
                    >
                      {busyId === order.id ? t('cancelling') : t('cancel')}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
