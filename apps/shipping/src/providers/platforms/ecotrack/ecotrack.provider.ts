import type { ParcelDimensions, ShipmentPaymentStatus, ShipmentStatus } from '@repo/types';
import { BaseShippingProvider } from '../../base-provider.js';
import { CarrierAuthError, CarrierRequestError } from '../../carrier-errors.js';
import type { CarrierHttpClient } from '../../carrier-http.client.js';
import type {
  ProviderFactory,
  ProviderLabel,
  ProviderLocations,
  ProviderRate,
  ProviderRateRequest,
  ProviderShipmentRequest,
  ProviderShipmentResult,
  ProviderStatusUpdate,
} from '../../shipping-provider.js';
import type {
  EcotrackCommune,
  EcotrackCreateResult,
  EcotrackDesks,
  EcotrackFees,
  EcotrackTrackingInfo,
  EcotrackWeightRule,
  EcotrackWilaya,
} from './ecotrack.types.js';
import { ECOTRACK_COMMUNE_OVERRIDES } from './ecotrack.location-overrides.js';

/** Ecotrack allows 50 requests/minute per account. */
const MIN_INTERVAL_MS = 1300;
const FEES_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_WEIGHT_KG = 1;
const ID_SEPARATOR = '|';

/**
 * Both the order status codes (`get/orders/status`) and the tracking activity
 * codes (`get/tracking/info`) of the Ecotrack docs.
 */
export const ECOTRACK_STATUS_MAP: Record<string, ShipmentStatus> = {
  // Order status codes
  en_preparation_stock: 'READY',
  prete_a_expedier: 'READY',
  en_ramassage: 'READY',
  vers_hub: 'IN_TRANSIT',
  en_hub: 'IN_TRANSIT',
  vers_wilaya: 'IN_TRANSIT',
  en_preparation: 'IN_TRANSIT',
  en_livraison: 'OUT_FOR_DELIVERY',
  suspendu: 'DELIVERY_FAILED',
  livre_non_encaisse: 'DELIVERED',
  encaisse_non_paye: 'DELIVERED',
  paiements_prets: 'DELIVERED',
  paye_et_archive: 'DELIVERED',
  retour_chez_livreur: 'RETURNING',
  retour_transit_entrepot: 'RETURNING',
  retour_en_traitement: 'RETURNING',
  retour_recu: 'RETURNED',
  retour_archive: 'RETURNED',
  annule: 'CANCELLED',
  // Tracking activity codes
  order_information_received_by_carrier: 'READY',
  picked: 'PICKED_UP',
  accepted_by_carrier: 'IN_TRANSIT',
  dispatched_to_driver: 'OUT_FOR_DELIVERY',
  attempt_delivery: 'DELIVERY_FAILED',
  return_asked: 'RETURNING',
  return_in_transit: 'RETURNING',
  return_received: 'RETURNED',
  livred: 'DELIVERED',
  encaissed: 'DELIVERED',
  payed: 'DELIVERED',
};

/** Ecotrack encodes the cash-on-delivery money flow in its statuses. */
export const ECOTRACK_PAYMENT_MAP: Record<string, ShipmentPaymentStatus> = {
  livre_non_encaisse: 'UNPAID',
  encaisse_non_paye: 'COLLECTED',
  paiements_prets: 'COLLECTED',
  paye_et_archive: 'PAID',
  encaissed: 'COLLECTED',
  payed: 'PAID',
};

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Ecotrack ids are synthetic: communes and desks have no id of their own. */
export function communeId(wilayaId: number | string, name: string): string {
  return `${wilayaId}${ID_SEPARATOR}${name}`;
}

export function deskId(wilayaId: number | string, commune: string | null, name: string): string {
  return [wilayaId, commune ?? '', name].join(ID_SEPARATOR).slice(0, 100);
}

function parseDeskId(id: string): { wilayaId: string; commune: string | null } {
  const [wilayaId = '', commune = ''] = id.split(ID_SEPARATOR);
  return { wilayaId, commune: commune || null };
}

/** Weight surcharge: `surfacturation` DA for each `pour_chaque_KG` above `a_partir_de_KG`. */
export function weightSurcharge(
  parcel: ParcelDimensions | undefined,
  rule: EcotrackWeightRule | undefined,
  deliveryType: 'HOME' | 'STOP_DESK',
): number {
  if (!parcel || !rule) return 0;
  const from = toNumber(rule.a_partir_de_KG) ?? 0;
  const step = toNumber(rule.pour_chaque_KG) || 1;
  const fee = toNumber(
    deliveryType === 'HOME' ? rule.surfacturation_a_domicile_DA : rule.surfacturation_stopdesk_DA,
  ) ?? 0;
  const extra = parcel.weight - from;
  return extra > 0 ? Math.ceil(extra / step) * fee : 0;
}

/** Accepts `YYYY-MM-DD`, `DD-MM-YYYY` or `DD/MM/YYYY` plus an optional time; Algeria time. */
export function parseEcotrackDate(date?: string, time?: string): Date {
  if (date) {
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
    const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})/.exec(date);
    const day = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : null;
    const clock = /^\d{2}:\d{2}(:\d{2})?$/.test(time ?? '') ? time!.padEnd(8, ':00') : '00:00:00';
    if (day) {
      const parsed = new Date(`${day}T${clock}+01:00`);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
  }
  return new Date();
}

/**
 * Ecotrack white-label platform: one adapter for every company hosted on
 * `<company>.ecotrack.dz` (Anderson, ...), they only differ by base URL and
 * API token. Auth: `Authorization: Bearer <token>`.
 *
 * - Communes are identified by name (`commune`) + wilaya number (`code_wilaya`).
 * - A stop-desk order is a flag (`stop_desk=1`): the parcel goes to the
 *   station of the commune sent, so we send the chosen desk's commune.
 * - No webhooks: status is read with `getTracking` (polling).
 */
export class EcotrackProvider extends BaseShippingProvider {
  protected readonly statusMap = ECOTRACK_STATUS_MAP;
  protected readonly paymentMap = ECOTRACK_PAYMENT_MAP;
  private httpClient: CarrierHttpClient | null = null;

  private client(): CarrierHttpClient {
    this.httpClient ??= this.http(
      { Authorization: `Bearer ${this.credential('apiToken')}` },
      { minIntervalMs: MIN_INTERVAL_MS },
    );
    return this.httpClient;
  }

  private cacheKey(...parts: string[]): string {
    // Token prefix only: enough to separate accounts without keeping the secret.
    return [this.code, this.credential('apiToken').slice(0, 8), ...parts].join(':');
  }

  async verifyCredentials(): Promise<void> {
    const { data } = await this.client().get<{ success: boolean; message?: string }>(
      'validate/token',
      { query: { api_token: this.credential('apiToken') } },
    );
    if (!data?.success) {
      throw new CarrierAuthError(this.code, `Token refused: ${data?.message ?? 'unknown reason'}`);
    }
  }

  async fetchLocations(): Promise<ProviderLocations> {
    const { data: wilayas } = await this.client().get<EcotrackWilaya[]>('get/wilayas');
    const { data: communesRaw } = await this.client().get<
      EcotrackCommune[] | Record<string, EcotrackCommune>
    >('get/communes');
    const { data: desks } = await this.client().get<EcotrackDesks>('get/desks');
    const communes = Array.isArray(communesRaw) ? communesRaw : Object.values(communesRaw ?? {});

    return {
      wilayas: (wilayas ?? []).map((wilaya) => ({
        externalId: String(wilaya.wilaya_id),
        name: wilaya.wilaya_name,
        officialCode: String(wilaya.wilaya_id).padStart(2, '0'),
        raw: wilaya,
      })),
      communes: communes
        .filter((commune) => commune.is_active)
        .map((commune) => ({
          externalId: communeId(commune.wilaya_id, commune.nom),
          wilayaExternalId: String(commune.wilaya_id),
          name: commune.nom,
          homeAvailable: true,
          stopDeskAvailable: commune.has_stop_desk === 1,
          raw: commune,
        })),
      stopDesks: (desks?.other_desks ?? []).map((desk) => ({
        externalId: deskId(desk.code_wilaya, desk.commune, desk.name),
        wilayaExternalId: String(desk.code_wilaya),
        communeExternalId: desk.commune ? communeId(desk.code_wilaya, desk.commune) : null,
        name: desk.name,
        address: desk.adresse,
        raw: desk,
      })),
      communeOverrides: ECOTRACK_COMMUNE_OVERRIDES,
    };
  }

  private fees(): Promise<EcotrackFees> {
    return this.init.cache.getOrSet(this.cacheKey('fees'), FEES_TTL_MS, async () => {
      const { data } = await this.client().get<EcotrackFees>('get/fees');
      return data;
    });
  }

  /** Prices depend only on the destination wilaya (not the origin or commune). */
  async getRates(request: ProviderRateRequest): Promise<ProviderRate[]> {
    const fees = await this.fees();
    const wilaya = fees.livraison?.find(
      (row) => String(row.wilaya_id) === request.destination.wilaya.externalId,
    );
    if (!wilaya) return [];
    const rule = fees.poids?.livraison;
    const rates: ProviderRate[] = [];
    const home = toNumber(wilaya.tarif);
    const desk = toNumber(wilaya.tarif_stopdesk);
    if (home !== null && home > 0) {
      rates.push({ deliveryType: 'HOME', price: home + weightSurcharge(request.parcel, rule, 'HOME') });
    }
    if (desk !== null && desk > 0) {
      rates.push({
        deliveryType: 'STOP_DESK',
        price: desk + weightSurcharge(request.parcel, rule, 'STOP_DESK'),
      });
    }
    return rates;
  }

  /**
   * Creates the order (not yet "expédiée": Ecotrack keeps it editable until
   * `valid/order`). `montant` is what the customer pays, delivery included.
   */
  async createShipment(request: ProviderShipmentRequest): Promise<ProviderShipmentResult> {
    if (request.deliveryType === 'STOP_DESK' && !request.stopDesk) {
      throw new CarrierRequestError(this.code, 'A stop-desk is required', 422);
    }
    const desk = request.stopDesk ? parseDeskId(request.stopDesk.externalId) : null;
    const communeName =
      request.deliveryType === 'STOP_DESK' && desk?.commune
        ? desk.commune
        : request.destination.commune.name;
    const wilayaId =
      request.deliveryType === 'STOP_DESK' && desk?.wilayaId
        ? desk.wilayaId
        : request.destination.wilaya.externalId;

    const query = {
      reference: request.reference,
      nom_client: `${request.recipient.firstName} ${request.recipient.lastName}`.trim(),
      telephone: request.recipient.phone,
      telephone_2: request.recipient.phone2 ?? undefined,
      // Commune-level delivery: the commune is the address.
      adresse: communeName,
      commune: communeName,
      code_wilaya: Number(wilayaId),
      montant: Math.round(request.codAmount),
      remarque: request.notes?.slice(0, 255) || undefined,
      produit: request.productsDescription.slice(0, 255),
      type: 1,
      stop_desk: request.deliveryType === 'STOP_DESK' ? 1 : 0,
      weight: request.parcel?.weight ?? DEFAULT_WEIGHT_KG,
    };

    let data: EcotrackCreateResult;
    try {
      ({ data } = await this.client().post<EcotrackCreateResult>('create/order', { query }));
    } catch (error) {
      if (error instanceof CarrierRequestError && error.status === 422) {
        const details = error.details as EcotrackCreateResult | undefined;
        const fields = Object.values(details?.errors ?? {}).flat().join(' ');
        throw new CarrierRequestError(
          this.code,
          `${this.definition.name} refused the order: ${fields || details?.message || error.message}`,
          422,
          details,
        );
      }
      throw error;
    }
    if (!data?.success || !data.tracking) {
      throw new CarrierRequestError(
        this.code,
        `${this.definition.name} refused the order: ${data?.message ?? 'no reason given'}`,
        422,
        data,
      );
    }
    return {
      trackingNumber: data.tracking,
      raw: { request: { ...query, telephone: '[redacted]', telephone_2: undefined }, response: data },
    };
  }

  /** Only before the order is validated for shipping. */
  async cancelShipment(trackingNumber: string): Promise<void> {
    // Ecotrack answers {"delete":"success"} or {"delete":"fail"}; some
    // instances use {"success":true} or add a message.
    const { data } = await this.client().delete<{ delete?: string; success?: boolean; message?: string }>(
      'delete/order',
      { query: { tracking: trackingNumber } },
    );
    if (data?.success === true || data?.delete === 'success') return;
    const reason = data?.message
      ?? (data?.delete === 'fail'
        ? 'refused by the carrier (it may already be validated for pickup)'
        : `unexpected reply ${JSON.stringify(data)?.slice(0, 300)}`);
    throw new CarrierRequestError(this.code, `${this.definition.name} cannot cancel this order: ${reason}`, 409, data);
  }

  async getLabel(trackingNumber: string): Promise<ProviderLabel> {
    const { data } = await this.client().get<Buffer>('get/order/label', {
      query: { tracking: trackingNumber },
      responseType: 'buffer',
    });
    return { kind: 'pdf', data };
  }

  async getTracking(trackingNumber: string): Promise<ProviderStatusUpdate[]> {
    const { data } = await this.client().get<EcotrackTrackingInfo>('get/tracking/info', {
      query: { tracking: trackingNumber },
    });
    return (data?.activity ?? [])
      .filter((entry) => typeof entry.status === 'string' && entry.status)
      .map((entry) => ({
        trackingNumber,
        rawStatus: entry.status!,
        occurredAt: parseEcotrackDate(entry.date, entry.time),
        location: entry.scanLocation ?? null,
        raw: entry,
      }))
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  }
}

export const createEcotrackProvider: ProviderFactory = (init) => new EcotrackProvider(init);
