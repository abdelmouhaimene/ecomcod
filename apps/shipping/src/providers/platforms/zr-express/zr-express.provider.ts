import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ShipmentPaymentStatus, ShipmentStatus } from '@repo/types';
import { BaseShippingProvider } from '../../base-provider.js';
import { CarrierError, CarrierRequestError, CarrierWebhookSignatureError } from '../../carrier-errors.js';
import type { CarrierHttpClient } from '../../carrier-http.client.js';
import type {
  ProviderFactory,
  ProviderLabel,
  ProviderLocations,
  ProviderParcelSnapshot,
  ProviderRate,
  ProviderRateRequest,
  ProviderShipmentRequest,
  ProviderShipmentResult,
  ProviderStatusUpdate,
  WebhookRequest,
  WebhookResult,
} from '../../shipping-provider.js';
import type {
  ZrBulkResult,
  ZrHub,
  ZrLabels,
  ZrPage,
  ZrParcel,
  ZrProblem,
  ZrRate,
  ZrStateHistoryEntry,
  ZrTerritory,
  ZrWebhookEnvelope,
  ZrWorkflow,
} from './zr-express.types.js';

const RATES_TTL_MS = 6 * 60 * 60 * 1000;
const WORKFLOW_TTL_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 1000;
const MAX_PAGES = 50;
const DEFAULT_WEIGHT_KG = 1;
/** Svix rejects deliveries older than 5 minutes; so do we. */
const WEBHOOK_TOLERANCE_MS = 5 * 60 * 1000;
/** State a confirmed order is created in, so ZR picks it up without a second step. */
const READY_STATE = 'pret_a_expedier';

/**
 * Parcel states of the ZR Express workflow (`state.name`). Names come from
 * the API docs examples; anything else maps to UNKNOWN and keeps its raw name.
 */
export const ZR_STATUS_MAP: Record<string, ShipmentStatus> = {
  commande_recue: 'PENDING',
  pret_a_expedier: 'READY',
  confirme_au_bureau: 'IN_TRANSIT',
  vers_wilaya: 'IN_TRANSIT',
  en_transit: 'IN_TRANSIT',
  en_livraison: 'OUT_FOR_DELIVERY',
  sortie_en_livraison: 'OUT_FOR_DELIVERY',
  en_attente_du_client: 'AT_STOP_DESK',
  echec_livraison: 'DELIVERY_FAILED',
  suspendu: 'DELIVERY_FAILED',
  livre: 'DELIVERED',
  encaisse: 'DELIVERED',
  recouvert: 'DELIVERED',
  paye: 'DELIVERED',
  retour: 'RETURNING',
  en_retour: 'RETURNING',
  retour_en_cours: 'RETURNING',
  retourne: 'RETURNED',
  retour_recu: 'RETURNED',
  retour_au_vendeur: 'RETURNED',
  annule: 'CANCELLED',
  supprime: 'CANCELLED',
};

const ZR_PAYMENT_MAP: Record<string, ShipmentPaymentStatus> = {
  livre: 'UNPAID',
  encaisse: 'COLLECTED',
  recouvert: 'COLLECTED',
  paye: 'PAID',
};

/** `0550123456` / `213550123456` / `+213 550 12 34 56` -> `+213550123456`. */
export function toInternationalPhone(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;
  if (digits.startsWith('213')) return `+${digits}`;
  if (digits.startsWith('0')) return `+213${digits.slice(1)}`;
  return `+213${digits}`;
}

/** Readable message from a ZR RFC 7807 error body. */
function problemMessage(details: unknown): string | null {
  if (!details || typeof details !== 'object') return null;
  const problem = details as ZrProblem;
  const reasons = (problem.errors ?? [])
    .map((error) => error?.description?.trim())
    .filter((reason): reason is string => Boolean(reason));
  if (reasons.length) return reasons.join(' ');
  return problem.detail?.trim() || problem.title?.trim() || null;
}

function parseDate(raw: string | null | undefined): Date {
  const date = raw ? new Date(raw) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

/**
 * ZR Express platform (api.zrexpress.app). Auth: `X-Tenant` (tenant UUID) and
 * `X-Api-Key` (secret token created in the ZR portal under API Rest > Token API).
 *
 * Written from the public API docs; not yet run against a live account.
 */
export class ZrExpressProvider extends BaseShippingProvider {
  protected readonly statusMap = ZR_STATUS_MAP;
  protected readonly paymentMap = ZR_PAYMENT_MAP;

  protected client(): CarrierHttpClient {
    return this.http({
      'X-Tenant': this.credential('tenantId'),
      'X-Api-Key': this.credential('apiKey'),
      Accept: 'application/json',
    });
  }

  private cacheKey(name: string): string {
    return `${this.code}:${this.credentials.tenantId ?? ''}:${name}`;
  }

  /** Re-throws a 4xx with ZR's own validation messages. */
  private explain(error: unknown, action: string): never {
    if (error instanceof CarrierRequestError) {
      const reason = problemMessage(error.details);
      if (reason) {
        throw new CarrierRequestError(this.code, `${this.definition.name} ${action}: ${reason}`, error.status, error.details);
      }
    }
    throw error;
  }

  async verifyCredentials(): Promise<void> {
    await this.client().get('users/profile');
  }

  /** Every page of a `.../search` endpoint. */
  private async searchAll<T>(path: string, body: Record<string, unknown> = {}): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const { data } = await this.client().post<ZrPage<T>>(path, {
        body: { ...body, pageNumber: page, pageSize: PAGE_SIZE },
      });
      items.push(...(data?.items ?? []));
      const more = data?.hasNext ?? (data?.totalPages !== undefined && page < data.totalPages);
      if (!more) break;
    }
    return items;
  }

  async fetchLocations(): Promise<ProviderLocations> {
    const territories = await this.searchAll<ZrTerritory>('territories/search', {
      orderBy: ['code asc'],
      includeUnavailable: true,
    });
    const wilayas = territories.filter((territory) => territory.level?.toLowerCase() === 'wilaya');
    const wilayaIds = new Set(wilayas.map((wilaya) => wilaya.id));
    const communes = territories.filter(
      (territory) => territory.level?.toLowerCase() === 'commune' && territory.parentId && wilayaIds.has(territory.parentId),
    );

    const hubs = await this.searchAll<ZrHub>('hubs/search');
    const desks = hubs.filter(
      (hub) => (hub.isPickupPoint || hub.type?.toLowerCase() === 'stopdesk') && hub.address?.cityTerritoryId,
    );

    return {
      wilayas: wilayas.map((wilaya) => ({
        externalId: wilaya.id,
        name: wilaya.name?.trim() || String(wilaya.code ?? wilaya.id),
        officialCode: wilaya.code ? String(wilaya.code).padStart(2, '0') : null,
        raw: wilaya,
      })),
      communes: communes.map((commune) => ({
        externalId: commune.id,
        wilayaExternalId: commune.parentId!,
        name: commune.name?.trim() || commune.id,
        homeAvailable: commune.delivery?.hasHomeDelivery ?? true,
        stopDeskAvailable: commune.delivery?.hasPickupPoint ?? false,
        raw: commune,
      })),
      stopDesks: desks.map((hub) => ({
        externalId: hub.id,
        wilayaExternalId: hub.address!.cityTerritoryId!,
        communeExternalId: hub.address?.districtTerritoryId ?? null,
        name: hub.name?.trim() || hub.id,
        address: [hub.address?.street, hub.address?.district].filter(Boolean).join(', ') || null,
        raw: hub,
      })),
    };
  }

  private rates(): Promise<ZrRate[]> {
    return this.init.cache.getOrSet(this.cacheKey('rates'), RATES_TTL_MS, async () => {
      const { data } = await this.client().get<{ rates?: ZrRate[] }>('delivery-pricing/rates');
      return data?.rates ?? [];
    });
  }

  async getRates(request: ProviderRateRequest): Promise<ProviderRate[]> {
    const rates = await this.rates();
    // A commune-level price wins over the wilaya price when ZR has one.
    const rate =
      rates.find((entry) => entry.toTerritoryId === request.destination.commune.externalId) ??
      rates.find((entry) => entry.toTerritoryId === request.destination.wilaya.externalId);
    const result: ProviderRate[] = [];
    for (const price of rate?.deliveryPrices ?? []) {
      const amount = Number(price?.price);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const type = price?.deliveryType?.toLowerCase();
      if (type === 'home') result.push({ deliveryType: 'HOME', price: amount });
      else if (type === 'pickup-point') result.push({ deliveryType: 'STOP_DESK', price: amount });
    }
    return result;
  }

  /** Id of the "ready to ship" state in the tenant's default workflow, if found. */
  private async readyStateId(): Promise<string | null> {
    try {
      return await this.init.cache.getOrSet(this.cacheKey('ready-state'), WORKFLOW_TTL_MS, async () => {
        const workflows = await this.searchAll<ZrWorkflow>('workflows/search');
        const ordered = [...workflows].sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
        for (const workflow of ordered) {
          const state = workflow.states?.find((entry) => entry.name === READY_STATE);
          if (state) return state.id;
        }
        return null;
      });
    } catch {
      // Without it the parcel is created in ZR's first state ("commande reçue").
      return null;
    }
  }

  async createShipment(request: ProviderShipmentRequest): Promise<ProviderShipmentResult> {
    if (request.deliveryType === 'STOP_DESK' && !request.stopDesk) {
      throw new CarrierRequestError(this.code, 'A stop-desk is required', 422);
    }
    const name = `${request.recipient.firstName} ${request.recipient.lastName}`.trim();
    const description = request.productsDescription.trim().slice(0, 250).padEnd(2, '.');
    const amount = Math.round(request.codAmount);
    const stateId = await this.readyStateId();

    const body = {
      customer: {
        // ZR wants a customer id; a fresh one means "not linked to a ZR customer".
        customerId: crypto.randomUUID(),
        name: name.slice(0, 100).padEnd(2, '.'),
        phone: {
          number1: toInternationalPhone(request.recipient.phone),
          ...(request.recipient.phone2 ? { number2: toInternationalPhone(request.recipient.phone2) } : {}),
        },
      },
      deliveryAddress: {
        cityTerritoryId: request.destination.wilaya.externalId,
        districtTerritoryId: request.destination.commune.externalId,
        // Commune-level delivery: the commune is the address.
        street: request.destination.commune.name,
      },
      ...(request.deliveryType === 'STOP_DESK' ? { hubId: request.stopDesk!.externalId } : {}),
      deliveryType: request.deliveryType === 'STOP_DESK' ? 'pickup-point' : 'home',
      orderedProducts: [
        {
          productName: description.slice(0, 100),
          unitPrice: amount,
          quantity: 1,
          stockType: 'none',
          weight: request.parcel?.weight ?? DEFAULT_WEIGHT_KG,
        },
      ],
      description,
      amount,
      weight: { weight: request.parcel?.weight ?? DEFAULT_WEIGHT_KG },
      externalId: request.reference,
      ...(stateId ? { stateId } : {}),
    };

    let id: string | undefined;
    try {
      const { data } = await this.client().post<{ id?: string }>('parcels', { body });
      id = data?.id;
    } catch (error) {
      this.explain(error, 'refused the order');
    }
    if (!id) {
      throw new CarrierRequestError(this.code, `${this.definition.name} refused the order: no parcel id returned`, 422);
    }
    // Creation only returns the id; the tracking number is on the parcel.
    const parcel = await this.fetchParcel(id);
    if (!parcel.trackingNumber) {
      throw new CarrierError(this.code, `${this.definition.name} created parcel ${id} without a tracking number`, parcel);
    }
    const { phone: _phone, ...customer } = body.customer;
    return {
      trackingNumber: parcel.trackingNumber,
      externalId: id,
      fee: typeof parcel.deliveryPrice === 'number' ? parcel.deliveryPrice : null,
      rawStatus: parcel.state?.name ?? null,
      raw: { request: { ...body, customer: { ...customer, phone: '[redacted]' } }, response: { id } },
    };
  }

  /** Accepts the parcel id or its tracking number. */
  private async fetchParcel(idOrTracking: string): Promise<ZrParcel> {
    const { data } = await this.client().get<ZrParcel>(`parcels/${encodeURIComponent(idOrTracking)}`);
    if (!data?.id) {
      throw new CarrierRequestError(this.code, `${this.definition.name} has no parcel ${idOrTracking}`, 404, data);
    }
    return data;
  }

  async cancelShipment(trackingNumber: string): Promise<void> {
    let data: ZrBulkResult | undefined;
    try {
      ({ data } = await this.client().delete<ZrBulkResult>('parcels/bulk/by-tracking-number', {
        body: { trackingNumbers: [trackingNumber] },
      }));
    } catch (error) {
      if (error instanceof CarrierRequestError && error.details && typeof error.details === 'object' && 'failures' in error.details) {
        data = error.details as ZrBulkResult;
      } else {
        this.explain(error, 'cannot cancel this order');
      }
    }
    if ((data?.successCount ?? 0) > 0) return;
    const failure = data?.failures?.[0];
    const reason = failure?.errorMessage || failure?.errorCode || 'refused by the carrier (it may already be on its way)';
    throw new CarrierRequestError(this.code, `${this.definition.name} cannot cancel this order: ${reason}`, 409, data);
  }

  async getLabel(trackingNumber: string): Promise<ProviderLabel> {
    const { data } = await this.client().post<ZrLabels>('parcels/labels/individual', {
      body: { trackingNumbers: [trackingNumber] },
    });
    const url = data?.parcelLabelFiles?.find((file) => file?.fileUrl && (!file.trackingNumber || file.trackingNumber === trackingNumber))?.fileUrl;
    if (!url) {
      throw new CarrierRequestError(this.code, `${this.definition.name} returned no label for ${trackingNumber}`, 404, data);
    }
    return { kind: 'url', url };
  }

  async getParcel(trackingNumber: string): Promise<ProviderParcelSnapshot> {
    const parcel = await this.fetchParcel(trackingNumber);
    const rawStatus = parcel.state?.name ?? null;
    return {
      rawStatus,
      rawPaymentStatus: rawStatus,
      fee: typeof parcel.deliveryPrice === 'number' ? parcel.deliveryPrice : null,
    };
  }

  async getTracking(trackingNumber: string): Promise<ProviderStatusUpdate[]> {
    const parcel = await this.fetchParcel(trackingNumber);
    const { data } = await this.client().get<ZrStateHistoryEntry[]>(`parcels/${parcel.id}/state-history`);
    return (Array.isArray(data) ? data : [])
      .filter((entry) => entry?.newState?.name)
      .map((entry) => {
        const situation = entry.situations?.at(-1)?.situationName;
        return {
          trackingNumber,
          rawStatus: entry.newState!.name!,
          occurredAt: parseDate(entry.createdAt),
          message: situation || entry.comment || entry.newState?.description || null,
          location: entry.location?.hubName ?? entry.location?.hubCity ?? null,
          eventId: entry.id ?? null,
          raw: entry,
        };
      })
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  }

  async handleWebhook(request: WebhookRequest): Promise<WebhookResult> {
    if (request.method === 'GET') return { reply: { status: 200, body: 'ok' }, updates: [] };
    this.verifySignature(request);

    const envelope = request.body as ZrWebhookEnvelope | null;
    const parcel = envelope?.data;
    const trackingNumber = parcel?.trackingNumber;
    const rawStatus = parcel?.state?.name;
    if (!trackingNumber || !rawStatus) return { updates: [] };
    if (envelope?.eventType !== 'parcel.state.updated' && envelope?.eventType !== 'parcel.state.situation.created') {
      return { updates: [] };
    }
    const header = request.headers['svix-id'];
    const eventId = Array.isArray(header) ? header[0] : header;
    const update: ProviderStatusUpdate = {
      trackingNumber,
      rawStatus,
      occurredAt: parseDate(envelope.occurredAt ?? parcel.lastStateUpdateAt),
      message: parcel.situation?.name ?? null,
      eventId: eventId ?? null,
      raw: envelope,
    };
    const payment = this.mapPayment(rawStatus);
    return {
      updates: [update],
      payments: payment ? [{ trackingNumber, rawPaymentStatus: rawStatus, occurredAt: update.occurredAt }] : [],
    };
  }

  /** Svix signature: HMAC-SHA256 of `id.timestamp.body` with the `whsec_` secret. */
  private verifySignature(request: WebhookRequest): void {
    const secret = this.credentials.webhookSecret?.trim();
    if (!secret) return;
    const read = (name: string) => {
      const value = request.headers[name];
      return Array.isArray(value) ? value[0] : value;
    };
    const id = read('svix-id');
    const timestamp = read('svix-timestamp');
    const signatures = read('svix-signature');
    if (!id || !timestamp || !signatures || !request.rawBody) {
      throw new CarrierWebhookSignatureError(this.code, 'Missing webhook signature');
    }
    const sentAt = Number(timestamp) * 1000;
    if (!Number.isFinite(sentAt) || Math.abs(Date.now() - sentAt) > WEBHOOK_TOLERANCE_MS) {
      throw new CarrierWebhookSignatureError(this.code, 'Webhook timestamp too old');
    }
    const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
    const expected = createHmac('sha256', key)
      .update(`${id}.${timestamp}.`)
      .update(request.rawBody)
      .digest();
    const valid = signatures.split(' ').some((part) => {
      const [version, value] = part.split(',');
      if (version !== 'v1' || !value) return false;
      const given = Buffer.from(value, 'base64');
      return given.length === expected.length && timingSafeEqual(given, expected);
    });
    if (!valid) throw new CarrierWebhookSignatureError(this.code, 'Invalid webhook signature');
  }
}

export const createZrExpressProvider: ProviderFactory = (init) => new ZrExpressProvider(init);
