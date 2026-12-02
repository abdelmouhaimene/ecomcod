import type {
  PublicTrackingConfig,
  PublicTrackingPixel,
  TrackingContent,
  TrackingEventName,
} from '@repo/types';
import { API_URL } from '../api';
import { captureClickIds, currentAttribution } from './attribution';

/**
 * Browser side of ads tracking. Each event gets one id that is used by the
 * pixel and by the server copy (Conversions API / Events API), so the
 * platform keeps a single event. Nothing here may ever break the page.
 */

type AnyFn = (...args: unknown[]) => void;
interface TiktokInstance {
  page: AnyFn;
  track: AnyFn;
  identify: AnyFn;
}
interface TrackingWindow extends Window {
  fbq?: AnyFn & { callMethod?: AnyFn; queue?: unknown[]; push?: AnyFn; loaded?: boolean; version?: string };
  _fbq?: unknown;
  ttq?: unknown[] & { instance?: (id: string) => TiktokInstance; load?: (id: string) => void; [key: string]: unknown };
  TiktokAnalyticsObject?: string;
  dataLayer?: unknown[];
  gtag?: AnyFn;
}

export interface TrackCustomer {
  phone?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  city?: string | null;
  state?: string | null;
  externalId?: string | null;
}

export interface TrackData {
  /** Reuse a known id (orders: `purchase-<orderId>`); a new one is made otherwise. */
  eventId?: string;
  value?: number;
  contents?: TrackingContent[];
  searchString?: string;
  /** Order number, sent as order_id / transaction_id. */
  orderId?: string;
  customer?: TrackCustomer;
}

const META_NAMES: Record<TrackingEventName, string> = {
  PageView: 'PageView',
  ViewContent: 'ViewContent',
  Search: 'Search',
  AddToCart: 'AddToCart',
  InitiateCheckout: 'InitiateCheckout',
  Lead: 'Lead',
  Purchase: 'Purchase',
  CompleteRegistration: 'CompleteRegistration',
};
const TIKTOK_NAMES: Record<TrackingEventName, string> = {
  PageView: 'Pageview',
  ViewContent: 'ViewContent',
  Search: 'Search',
  AddToCart: 'AddToCart',
  InitiateCheckout: 'InitiateCheckout',
  Lead: 'PlaceAnOrder',
  Purchase: 'CompletePayment',
  CompleteRegistration: 'CompleteRegistration',
};
const GOOGLE_NAMES: Record<TrackingEventName, string> = {
  PageView: 'page_view',
  ViewContent: 'view_item',
  Search: 'search',
  AddToCart: 'add_to_cart',
  InitiateCheckout: 'begin_checkout',
  Lead: 'generate_lead',
  Purchase: 'purchase',
  CompleteRegistration: 'sign_up',
};

let config: PublicTrackingConfig | null = null;
let initPromise: Promise<void> | null = null;
const pending: Array<() => void> = [];

const win = (): TrackingWindow => window as TrackingWindow;

export function newEventId(prefix = 'ev'): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${random}`;
}

function safely(action: () => void): void {
  try {
    action();
  } catch {
    // A blocked or broken third-party script must never break the storefront.
  }
}

function addScript(src: string): void {
  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

/** Algerian mobile -> +213XXXXXXXXX (pixels hash it themselves). */
function e164(phone: string | null | undefined): string | undefined {
  if (!phone) return undefined;
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('213')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return /^[567]\d{8}$/.test(digits) ? `+213${digits}` : undefined;
}

// ----------------------------------------------------------------- loaders

function loadMeta(pixels: PublicTrackingPixel[]): void {
  const w = win();
  if (!w.fbq) {
    // Meta's base code, without the inline <script>.
    const fbq = function (...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue!.push(args);
    } as NonNullable<TrackingWindow['fbq']>;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    w.fbq = fbq;
    if (!w._fbq) w._fbq = fbq;
    addScript('https://connect.facebook.net/en_US/fbevents.js');
  }
  for (const pixel of pixels) w.fbq!('init', pixel.pixelId);
}

function loadTiktok(pixels: PublicTrackingPixel[]): void {
  const w = win();
  if (!w.ttq) {
    // TikTok's base code, without the inline <script>.
    w.TiktokAnalyticsObject = 'ttq';
    const ttq = [] as unknown as NonNullable<TrackingWindow['ttq']> & Record<string, unknown>;
    const methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent'];
    const setAndDefer = (target: Record<string, unknown> & unknown[], method: string) => {
      target[method] = (...args: unknown[]) => target.push([method, ...args]);
    };
    for (const method of methods) setAndDefer(ttq, method);
    const registry: Record<string, unknown> = {};
    ttq._i = registry;
    ttq.instance = (id: string) => {
      const instance = (registry[id] ?? []) as Record<string, unknown> & unknown[];
      for (const method of methods) setAndDefer(instance, method);
      return instance as unknown as TiktokInstance;
    };
    ttq.load = (id: string) => {
      const url = 'https://analytics.tiktok.com/i18n/pixel/events.js';
      const list = [] as unknown as Record<string, unknown> & unknown[];
      list._u = url;
      registry[id] = list;
      ttq._t = { ...(ttq._t as object), [id]: Date.now() };
      ttq._o = { ...(ttq._o as object), [id]: {} };
      addScript(`${url}?sdkid=${encodeURIComponent(id)}&lib=ttq`);
    };
    w.ttq = ttq;
  }
  for (const pixel of pixels) w.ttq!.load!(pixel.pixelId);
}

function loadGoogle(pixels: PublicTrackingPixel[]): void {
  const w = win();
  if (!w.gtag) {
    w.dataLayer = w.dataLayer ?? [];
    w.gtag = function gtag() {
      // gtag.js reads the `arguments` object itself, not an array.
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer!.push(arguments);
    };
    w.gtag('js', new Date());
    addScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(pixels[0]?.pixelId ?? '')}`);
  }
  for (const pixel of pixels) {
    // Page views are sent by us on every route change (client navigation).
    w.gtag('config', pixel.pixelId, {
      send_page_view: false,
      ...(pixel.enhancedConversions ? { allow_enhanced_conversions: true } : {}),
    });
  }
}

// ----------------------------------------------------------------- senders

function contentsOf(data: TrackData) {
  return data.contents ?? [];
}

function sendMeta(pixel: PublicTrackingPixel, name: TrackingEventName, data: TrackData, eventId: string, currency: string) {
  const fbq = win().fbq;
  if (!fbq) return;
  // Customer data for matching comes with the server copy of the same event id.
  const contents = contentsOf(data);
  const params: Record<string, unknown> = { currency };
  if (data.value !== undefined) params.value = data.value;
  if (data.orderId) params.order_id = data.orderId;
  if (data.searchString) params.search_string = data.searchString;
  if (contents.length > 0) {
    params.content_type = 'product';
    params.content_ids = contents.map((content) => content.id);
    params.contents = contents.map((content) => ({ id: content.id, quantity: content.quantity, item_price: content.price }));
    params.num_items = contents.reduce((sum, content) => sum + content.quantity, 0);
  }
  fbq('trackSingle', pixel.pixelId, META_NAMES[name], name === 'PageView' ? {} : params, { eventID: eventId });
}

function sendTiktok(pixel: PublicTrackingPixel, name: TrackingEventName, data: TrackData, eventId: string, currency: string) {
  const instance = win().ttq?.instance?.(pixel.pixelId);
  if (!instance) return;
  if (name === 'PageView') {
    instance.page();
    return;
  }
  if (data.customer && (name === 'Purchase' || name === 'Lead')) {
    instance.identify({ phone_number: e164(data.customer.phone), external_id: data.customer.externalId || undefined });
  }
  const contents = contentsOf(data);
  const params: Record<string, unknown> = { currency };
  if (data.value !== undefined) params.value = data.value;
  if (data.searchString) params.query = data.searchString;
  if (data.orderId) params.order_id = data.orderId;
  if (contents.length > 0) {
    params.content_type = 'product';
    params.contents = contents.map((content) => ({
      content_id: content.id,
      content_name: content.name,
      quantity: content.quantity,
      price: content.price,
    }));
  }
  instance.track(TIKTOK_NAMES[name], params, { event_id: eventId });
}

function sendGoogle(pixel: PublicTrackingPixel, name: TrackingEventName, data: TrackData, currency: string) {
  const gtag = win().gtag;
  if (!gtag) return;
  const isAds = pixel.pixelId.startsWith('AW-');
  if (pixel.enhancedConversions && data.customer && (name === 'Purchase' || name === 'Lead')) {
    gtag('set', 'user_data', {
      phone_number: e164(data.customer.phone),
      address: {
        first_name: data.customer.firstName || undefined,
        last_name: data.customer.lastName || undefined,
        city: data.customer.city || undefined,
        region: data.customer.state || undefined,
        country: 'DZ',
      },
    });
  }
  if (name === 'PageView') {
    gtag('event', 'page_view', { send_to: pixel.pixelId });
    return;
  }
  const value = data.value;
  if (isAds) {
    // Google Ads only records events mapped to a conversion action label.
    const label = pixel.conversionLabels?.[name];
    if (!label) return;
    gtag('event', 'conversion', {
      send_to: `${pixel.pixelId}/${label}`,
      ...(value !== undefined ? { value, currency } : {}),
      ...(data.orderId ? { transaction_id: data.orderId } : {}),
    });
    return;
  }
  gtag('event', GOOGLE_NAMES[name], {
    send_to: pixel.pixelId,
    currency,
    ...(value !== undefined ? { value } : {}),
    ...(data.orderId ? { transaction_id: data.orderId } : {}),
    ...(data.searchString ? { search_term: data.searchString } : {}),
    items: contentsOf(data).map((content) => ({
      item_id: content.id,
      item_name: content.name,
      quantity: content.quantity,
      price: content.price,
    })),
  });
}

function relay(name: TrackingEventName, data: TrackData, eventId: string): void {
  if (!config?.relayEvents.includes(name as never)) return;
  safely(() => {
    void fetch(`${API_URL}/v1/tracking/events`, {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name,
        eventId,
        value: data.value,
        contents: data.contents?.slice(0, 50),
        searchString: data.searchString?.slice(0, 200),
        attribution: currentAttribution(),
      }),
    }).catch(() => undefined);
  });
}

function dispatch(name: TrackingEventName, data: TrackData, eventId: string): void {
  if (!config) return;
  const currency = config.currency;
  for (const pixel of config.pixels) {
    if (!pixel.events.includes(name)) continue;
    safely(() => {
      if (pixel.platform === 'META') sendMeta(pixel, name, data, eventId, currency);
      else if (pixel.platform === 'TIKTOK') sendTiktok(pixel, name, data, eventId, currency);
      else sendGoogle(pixel, name, data, currency);
    });
  }
  relay(name, data, eventId);
}

// ------------------------------------------------------------------ public

/** Loads the pixels configured in the dashboard. Safe to call many times. */
export function initTracking(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (initPromise) return initPromise;
  safely(captureClickIds);
  initPromise = fetch(`${API_URL}/v1/tracking/config`, { credentials: 'omit', cache: 'no-store' })
    .then((response) => (response.ok ? (response.json() as Promise<PublicTrackingConfig>) : null))
    .then((value) => {
      config = value;
      if (value) {
        const by = (platform: PublicTrackingPixel['platform']) => value.pixels.filter((pixel) => pixel.platform === platform);
        safely(() => by('META').length && loadMeta(by('META')));
        safely(() => by('TIKTOK').length && loadTiktok(by('TIKTOK')));
        safely(() => by('GOOGLE').length && loadGoogle(by('GOOGLE')));
      }
    })
    .catch(() => {
      config = null;
    })
    .finally(() => {
      for (const run of pending.splice(0)) run();
    });
  return initPromise;
}

const recent = new Map<string, number>();

/** Same event for the same thing within 2 s (double renders, double clicks): send once. */
function isRepeat(key: string): boolean {
  const now = Date.now();
  const last = recent.get(key);
  recent.set(key, now);
  if (recent.size > 200) recent.clear();
  return last !== undefined && now - last < 2000;
}

/**
 * Sends a store event to every pixel that tracks it. Returns the event id.
 * `dedupeKey` drops a repeat of the same event for the same key within 2 s.
 */
export function trackEvent(name: TrackingEventName, data: TrackData = {}, dedupeKey?: string): string {
  const eventId = data.eventId ?? newEventId(name.toLowerCase());
  if (typeof window === 'undefined') return eventId;
  if (dedupeKey && isRepeat(`${name}:${dedupeKey}`)) return eventId;
  const run = () => dispatch(name, data, eventId);
  if (config) run();
  else {
    pending.push(run);
    void initTracking();
  }
  return eventId;
}

/**
 * Order placement, fired once per order on the confirmation page. Pixels
 * where placement counts as the sale get a Purchase; the others a Lead (their
 * Purchase is sent by the server at confirmation/delivery). Ids match the
 * server's (`purchase-<id>` / `lead-<id>`), so nothing is counted twice.
 */
export function trackOrderPlaced(order: { id: string; orderNumber: string; value: number; contents: TrackingContent[]; customer: TrackCustomer }): void {
  if (typeof window === 'undefined') return;
  const key = `tracked-order-${order.id}`;
  try {
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, '1');
  } catch {
    // Storage off: event ids still deduplicate on the platforms.
  }
  const run = () => {
    if (!config) return;
    const base = { value: order.value, contents: order.contents, orderId: order.orderNumber, customer: order.customer };
    const currency = config.currency;
    for (const pixel of config.pixels) {
      const name: TrackingEventName = pixel.purchaseOnPlacement ? 'Purchase' : 'Lead';
      if (!pixel.events.includes(name)) continue;
      const eventId = `${name.toLowerCase()}-${order.id}`;
      safely(() => {
        if (pixel.platform === 'META') sendMeta(pixel, name, base, eventId, currency);
        else if (pixel.platform === 'TIKTOK') sendTiktok(pixel, name, base, eventId, currency);
        else sendGoogle(pixel, name, base, currency);
      });
    }
  };
  if (config) run();
  else {
    pending.push(run);
    void initTracking();
  }
}
