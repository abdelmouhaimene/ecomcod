import type { ParcelDimensions, ShipmentPaymentStatus, ShipmentStatus } from '@repo/types';
import { createHmac } from 'node:crypto';
import { safeEqual } from '../../../common/crypto/safe-equal.js';
import { BaseShippingProvider } from '../../base-provider.js';
import { CarrierRequestError, CarrierWebhookSignatureError } from '../../carrier-errors.js';
import type { CarrierHttpClient } from '../../carrier-http.client.js';
import type {
  ProviderFactory,
  ProviderLabel,
  ProviderLocations,
  ProviderParcelSnapshot,
  ProviderPaymentUpdate,
  ProviderRate,
  ProviderRateRequest,
  ProviderShipmentRequest,
  ProviderShipmentResult,
  ProviderStatusUpdate,
  WebhookRequest,
  WebhookResult,
} from '../../shipping-provider.js';
import type {
  YalidineCenter,
  YalidineCommune,
  YalidineFees,
  YalidineHistory,
  YalidinePage,
  YalidineParcel,
  YalidineParcelInput,
  YalidineParcelResult,
  YalidineWebhookPayload,
  YalidineWilaya,
} from './yalidine.types.js';
import { YALIDINE_COMMUNE_OVERRIDES } from './yalidine.location-overrides.js';

/** Yalidine allows 5 requests/second per account; stay under it. */
const MIN_INTERVAL_MS = 250;
const PAGE_SIZE = 1000;
/** Fees change rarely; one call per wilaya pair every few hours is plenty. */
const FEES_TTL_MS = 6 * 60 * 60 * 1000;
/** Yalidine caps `price` and `declared_value`. */
const MAX_AMOUNT = 150_000;
const FREE_WEIGHT_KG = 5;
const DEFAULT_WEIGHT_KG = 1;

/** Statuses from the Yalidine docs, in lifecycle order. */
export const YALIDINE_STATUS_MAP: Record<string, ShipmentStatus> = {
  'Pas encore expédié': 'READY',
  'A vérifier': 'READY',
  'En préparation': 'READY',
  'Pas encore ramassé': 'READY',
  'Prêt à expédier': 'READY',
  'En passation': 'PICKED_UP',
  Ramassé: 'PICKED_UP',
  Bloqué: 'IN_TRANSIT',
  Débloqué: 'IN_TRANSIT',
  Transfert: 'IN_TRANSIT',
  Expédié: 'IN_TRANSIT',
  Centre: 'IN_TRANSIT',
  'En localisation': 'IN_TRANSIT',
  'Vers Wilaya': 'IN_TRANSIT',
  'En transit': 'IN_TRANSIT',
  'Reçu à Wilaya': 'IN_TRANSIT',
  'Prêt pour livreur': 'IN_TRANSIT',
  'Alerte résolue': 'IN_TRANSIT',
  'En attente du client': 'AT_STOP_DESK',
  'Sorti en livraison': 'OUT_FOR_DELIVERY',
  'En attente': 'DELIVERY_FAILED',
  'En alerte': 'DELIVERY_FAILED',
  'Tentative échouée': 'DELIVERY_FAILED',
  Livré: 'DELIVERED',
  // Spelled this way by Yalidine; `statusKey` also folds the correct spelling.
  'Echèc livraison': 'RETURNING',
  'Retour vers centre': 'RETURNING',
  'Retourné au centre': 'RETURNING',
  'Retour transfert': 'RETURNING',
  'Retour groupé': 'RETURNING',
  'Retour à retirer': 'RETURNING',
  'Retour non retiré': 'RETURNING',
  'Retour vers vendeur': 'RETURNING',
  'Colis abandonné': 'RETURNING',
  'Echange échoué': 'RETURNING',
  'Retourné au vendeur': 'RETURNED',
  Annulé: 'CANCELLED',
  /** Synthetic status for the `parcel_deleted` webhook. */
  Supprimé: 'CANCELLED',
};

/**
 * Yalidine `payment_status` (parcel and `parcel_payment_updated` webhook).
 * Unofficial docs only list the codes; meanings inferred: `ready` and
 * `receivable` mean the cash was collected and is due to the store.
 */
export const YALIDINE_PAYMENT_MAP: Record<string, ShipmentPaymentStatus> = {
  'not-ready': 'UNPAID',
  ready: 'COLLECTED',
  receivable: 'COLLECTED',
  payed: 'PAID',
  paid: 'PAID',
};

/** Yalidine timestamps are Algeria local time (UTC+1, no DST). */
export function parseYalidineDate(value: string | null | undefined): Date {
  if (value && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return new Date(`${value.replace(' ', 'T')}+01:00`);
  }
  const parsed = value ? new Date(value) : new Date(NaN);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** max(real, volumetric) where volumetric = L×W×H / 5000 (cm → kg). */
export function billableWeight(parcel?: ParcelDimensions): number {
  if (!parcel) return DEFAULT_WEIGHT_KG;
  const volumetric =
    parcel.length && parcel.width && parcel.height
      ? (parcel.length * parcel.width * parcel.height) / 5000
      : 0;
  return Math.max(parcel.weight, volumetric);
}

export function oversizeFee(parcel: ParcelDimensions | undefined, feePerKg: number): number {
  const extra = billableWeight(parcel) - FREE_WEIGHT_KG;
  return extra > 0 ? Math.ceil(extra) * feePerKg : 0;
}

/**
 * Yalidine (and Guepex, same platform). Auth: `X-API-ID` + `X-API-TOKEN`.
 * Locations use Yalidine numeric ids. Commune ids look like official codes
 * but often are not (Yalidine 211 is Chlef, officially 0201), so communes are
 * matched by name only. Parcels are created with Yalidine's names.
 */
export class YalidineProvider extends BaseShippingProvider {
  protected readonly statusMap = YALIDINE_STATUS_MAP;
  protected readonly paymentMap = YALIDINE_PAYMENT_MAP;
  private httpClient: CarrierHttpClient | null = null;

  private client(): CarrierHttpClient {
    this.httpClient ??= this.http(
      {
        'X-API-ID': this.credential('apiId'),
        'X-API-TOKEN': this.credential('apiToken'),
      },
      { minIntervalMs: MIN_INTERVAL_MS },
    );
    return this.httpClient;
  }

  /** Cache scope: prices can differ per Yalidine account contract. */
  private cacheKey(...parts: Array<string | number>): string {
    return [this.code, this.credentials.apiId ?? '', ...parts].join(':');
  }

  private async fetchAll<T>(path: string, query: Record<string, string | number> = {}): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; ; page += 1) {
      const { data } = await this.client().get<YalidinePage<T>>(path, {
        query: { ...query, page, page_size: PAGE_SIZE },
      });
      items.push(...(data?.data ?? []));
      if (!data?.has_more) return items;
      if (page >= 50) throw new CarrierRequestError(this.code, `${path}: too many pages`, 500);
    }
  }

  async verifyCredentials(): Promise<void> {
    await this.client().get<YalidinePage<YalidineWilaya>>('wilayas/', {
      query: { page_size: 1 },
    });
  }

  async fetchLocations(): Promise<ProviderLocations> {
    const wilayas = await this.fetchAll<YalidineWilaya>('wilayas/');
    const communes = await this.fetchAll<YalidineCommune>('communes/');
    const centers = await this.fetchAll<YalidineCenter>('centers/');

    return {
      wilayas: wilayas
        .filter((wilaya) => wilaya.is_deliverable)
        .map((wilaya) => ({
          externalId: String(wilaya.id),
          name: wilaya.name,
          officialCode: String(wilaya.id).padStart(2, '0'),
          raw: wilaya,
        })),
      communes: communes
        .filter((commune) => commune.is_deliverable)
        .map((commune) => ({
          externalId: String(commune.id),
          wilayaExternalId: String(commune.wilaya_id),
          name: commune.name,
          homeAvailable: true,
          stopDeskAvailable: commune.has_stop_desk === 1,
          raw: commune,
        })),
      stopDesks: centers.map((center) => ({
        externalId: String(center.center_id),
        wilayaExternalId: String(center.wilaya_id),
        communeExternalId: String(center.commune_id),
        name: center.name,
        address: center.address,
        raw: center,
      })),
      communeOverrides: YALIDINE_COMMUNE_OVERRIDES,
    };
  }

  private fees(fromWilayaId: string, toWilayaId: string): Promise<YalidineFees> {
    return this.init.cache.getOrSet(
      this.cacheKey('fees', fromWilayaId, toWilayaId),
      FEES_TTL_MS,
      async () =>
        (
          await this.client().get<YalidineFees>('fees/', {
            query: { from_wilaya_id: fromWilayaId, to_wilaya_id: toWilayaId },
          })
        ).data,
    );
  }

  /**
   * Express prices for the commune plus the oversize fee. The COD commission
   * (`cod_percentage`) is billed to the store, not the customer, so it is not
   * part of the quote.
   */
  async getRates(request: ProviderRateRequest): Promise<ProviderRate[]> {
    const fees = await this.fees(
      request.origin.wilaya.externalId,
      request.destination.wilaya.externalId,
    );
    const commune = fees.per_commune?.[request.destination.commune.externalId];
    if (!commune) return [];

    const extra = oversizeFee(request.parcel, toNumber(fees.oversize_fee) ?? 0);
    const rates: ProviderRate[] = [];
    const home = toNumber(commune.express_home);
    const desk = toNumber(commune.express_desk);
    if (home !== null) rates.push({ deliveryType: 'HOME', price: home + extra });
    if (desk !== null) rates.push({ deliveryType: 'STOP_DESK', price: desk + extra });
    return rates;
  }

  /**
   * `codAmount` is everything the customer owes, shipping included, so the
   * parcel is sent with `freeshipping: true`: otherwise Yalidine would add
   * its delivery fee on top and the customer would pay shipping twice.
   */
  async createShipment(request: ProviderShipmentRequest): Promise<ProviderShipmentResult> {
    const price = Math.round(request.codAmount);
    const declaredValue = Math.round(request.declaredValue ?? request.codAmount);
    if (price > MAX_AMOUNT || declaredValue > MAX_AMOUNT) {
      throw new CarrierRequestError(
        this.code,
        `Yalidine accepts at most ${MAX_AMOUNT} DA per parcel`,
        422,
      );
    }
    if (request.deliveryType === 'STOP_DESK' && !request.stopDesk) {
      throw new CarrierRequestError(this.code, 'A stop-desk is required', 422);
    }

    const parcel = request.parcel;
    const phones = [request.recipient.phone, request.recipient.phone2].filter(Boolean).join(',');
    const input: YalidineParcelInput = {
      order_id: request.reference,
      from_wilaya_name: request.origin.wilaya.name,
      firstname: request.recipient.firstName,
      familyname: request.recipient.lastName,
      contact_phone: phones,
      // Commune-level delivery: Yalidine requires an address, the commune is it.
      address: request.destination.commune.name,
      to_commune_name: request.destination.commune.name,
      to_wilaya_name: request.destination.wilaya.name,
      product_list: request.productsDescription.slice(0, 250),
      price,
      do_insurance: false,
      declared_value: declaredValue,
      length: Math.round(parcel?.length ?? 0),
      width: Math.round(parcel?.width ?? 0),
      height: Math.round(parcel?.height ?? 0),
      weight: Math.max(parcel?.weight ?? DEFAULT_WEIGHT_KG, 0),
      freeshipping: true,
      is_stopdesk: request.deliveryType === 'STOP_DESK',
      stopdesk_id:
        request.deliveryType === 'STOP_DESK' ? Number(request.stopDesk?.externalId) : null,
      has_exchange: false,
      product_to_collect: null,
    };

    const { data } = await this.client().post<Record<string, YalidineParcelResult>>('parcels/', {
      body: [input],
    });
    const result = data?.[request.reference] ?? Object.values(data ?? {})[0];
    if (!result?.success || !result.tracking) {
      throw new CarrierRequestError(
        this.code,
        `Yalidine refused the parcel: ${result?.message || 'no reason given'}`,
        422,
        data,
      );
    }
    return {
      trackingNumber: result.tracking,
      externalId: result.import_id ? String(result.import_id) : null,
      labelUrl: result.label ?? null,
      raw: { request: { ...input, contact_phone: '[redacted]' }, response: result },
    };
  }

  /** Only possible while the parcel is still "En préparation". */
  async cancelShipment(trackingNumber: string): Promise<void> {
    const { data } = await this.client().delete<Array<{ tracking: string; deleted: boolean }>>(
      `parcels/${encodeURIComponent(trackingNumber)}`,
    );
    const entry = Array.isArray(data) ? data.find((row) => row.tracking === trackingNumber) : null;
    if (!entry?.deleted) {
      throw new CarrierRequestError(
        this.code,
        'Yalidine can only cancel parcels that are still "En préparation"',
        409,
        data,
      );
    }
  }

  async getLabel(trackingNumber: string): Promise<ProviderLabel> {
    const parcel = await this.fetchParcel(trackingNumber);
    if (!parcel.label) throw new CarrierRequestError(this.code, 'Yalidine returned no label', 404);
    return { kind: 'url', url: parcel.label };
  }

  async getTracking(trackingNumber: string): Promise<ProviderStatusUpdate[]> {
    const history = await this.fetchAll<YalidineHistory>('histories/', {
      tracking: trackingNumber,
    });
    return history
      .map((entry) => ({
        trackingNumber: entry.tracking,
        rawStatus: entry.status,
        occurredAt: parseYalidineDate(entry.date_status),
        message: entry.reason || null,
        location: [entry.center_name, entry.commune_name, entry.wilaya_name]
          .filter(Boolean)
          .join(', ') || null,
        raw: entry,
      }))
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  }

  /**
   * - GET `?subscribe=1&crc_token=X`: verification, answer X as plain text.
   * - POST `{ type, events[] }`: signed with `X-YALIDINE-SIGNATURE`, an
   *   HMAC-SHA256 of the raw body with the webhook secret (checked when the
   *   secret is configured; the secret URL token already authenticates).
   */
  async handleWebhook(request: WebhookRequest): Promise<WebhookResult> {
    const crcToken = request.query.crc_token;
    if (request.method === 'GET') {
      if (typeof crcToken === 'string' && crcToken) {
        return { reply: { status: 200, body: crcToken }, updates: [] };
      }
      return { reply: { status: 200, body: 'ok' }, updates: [] };
    }

    this.verifySignature(request);

    const payload = request.body as Partial<YalidineWebhookPayload> | null;
    const events = Array.isArray(payload?.events) ? payload.events : [];
    const updates: ProviderStatusUpdate[] = [];
    const payments: ProviderPaymentUpdate[] = [];
    for (const event of events) {
      const tracking = event?.data?.tracking;
      if (typeof tracking !== 'string' || !tracking) continue;
      if (payload?.type === 'parcel_status_updated' && typeof event.data.status === 'string') {
        updates.push({
          trackingNumber: tracking,
          rawStatus: event.data.status,
          occurredAt: parseYalidineDate(event.occurred_at),
          message: typeof event.data.reason === 'string' && event.data.reason ? event.data.reason : null,
          raw: event,
        });
      } else if (payload?.type === 'parcel_deleted') {
        updates.push({
          trackingNumber: tracking,
          rawStatus: 'Supprimé',
          occurredAt: parseYalidineDate(event.occurred_at),
          raw: event,
        });
      } else if (payload?.type === 'parcel_payment_updated' && typeof event.data.status === 'string') {
        payments.push({
          trackingNumber: tracking,
          rawPaymentStatus: event.data.status,
          occurredAt: parseYalidineDate(event.occurred_at),
        });
      }
      // parcel_created / parcel_edited: nothing to track.
    }
    return { updates, payments };
  }

  private verifySignature(request: WebhookRequest): void {
    const secret = this.credentials.webhookSecret?.trim();
    if (!secret) return;
    const header = request.headers['x-yalidine-signature'];
    const signature = Array.isArray(header) ? header[0] : header;
    if (!signature || !request.rawBody) {
      throw new CarrierWebhookSignatureError(this.code, 'Missing webhook signature');
    }
    const hmac = createHmac('sha256', secret).update(request.rawBody);
    const digest = hmac.digest();
    // The docs do not say hex or base64: accept both.
    const valid =
      safeEqual(signature.trim().toLowerCase(), digest.toString('hex')) ||
      safeEqual(signature.trim(), digest.toString('base64'));
    if (!valid) throw new CarrierWebhookSignatureError(this.code, 'Invalid webhook signature');
  }

  async getParcel(trackingNumber: string): Promise<ProviderParcelSnapshot> {
    const parcel = await this.fetchParcel(trackingNumber);
    const fee = parcel.delivery_fee === null || parcel.delivery_fee === undefined ? null : Number(parcel.delivery_fee);
    return {
      rawStatus: parcel.last_status,
      rawPaymentStatus: parcel.payment_status ?? null,
      fee: fee !== null && Number.isFinite(fee) ? fee : null,
      labelUrl: parcel.label,
    };
  }

  private async fetchParcel(trackingNumber: string): Promise<YalidineParcel> {
    const { data } = await this.client().get<YalidinePage<YalidineParcel>>(
      `parcels/${encodeURIComponent(trackingNumber)}`,
    );
    const parcel = data?.data?.[0];
    if (!parcel) throw new CarrierRequestError(this.code, `Parcel ${trackingNumber} not found`, 404);
    return parcel;
  }
}

export const createYalidineProvider: ProviderFactory = (init) => new YalidineProvider(init);
