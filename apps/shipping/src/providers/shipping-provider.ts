import type {
  CarrierAccountSettings,
  CarrierCapabilities,
  CarrierCredentialField,
  CarrierPlatform,
  DeliveryType,
  ParcelDimensions,
  ShipmentPaymentStatus,
  ShipmentRecipient,
  ShipmentStatus,
} from '@repo/types';
import type { CarrierHttpClient } from './carrier-http.client.js';
import type { ProviderCache } from './provider-cache.js';

/**
 * Contract every carrier adapter implements. Adapters only ever see the
 * carrier's own ids (wilaya/commune/stop-desk): translation from store codes
 * happens in the geography module before an adapter is called.
 */

/** Static description of one shipping company in the catalog. */
export interface CarrierDefinition {
  /** Stable id stored in the database, e.g. `yalidine`, `anderson`. */
  code: string;
  name: string;
  platform: CarrierPlatform;
  /** Default API base URL; an account can override it. */
  baseUrl: string;
  credentialFields: CarrierCredentialField[];
  capabilities: CarrierCapabilities;
  /** Flip to true once the adapter is implemented and tested. */
  implemented: boolean;
}

/** Everything an adapter needs, bound to one store account. */
export interface ProviderInit {
  definition: CarrierDefinition;
  credentials: Record<string, string>;
  settings: CarrierAccountSettings;
  /** Client on the account base URL; adapters add auth headers and pacing. */
  createHttpClient(
    headers: Record<string, string>,
    options?: { minIntervalMs?: number },
  ): CarrierHttpClient;
  /** Shared across requests; adapters prefix keys with whatever scopes them. */
  cache: ProviderCache;
}

/** A location identified by the carrier's own id. */
export interface CarrierRef {
  externalId: string;
  name: string;
}

export interface ProviderWilaya {
  externalId: string;
  name: string;
  nameAr?: string | null;
  /** Official 58-wilaya number when the carrier exposes it. */
  officialCode?: string | null;
  raw?: unknown;
}

export interface ProviderCommune {
  externalId: string;
  wilayaExternalId: string;
  name: string;
  nameAr?: string | null;
  homeAvailable: boolean;
  stopDeskAvailable: boolean;
  raw?: unknown;
}

export interface ProviderStopDesk {
  externalId: string;
  wilayaExternalId: string;
  communeExternalId?: string | null;
  name: string;
  address?: string | null;
  raw?: unknown;
}

export interface ProviderLocations {
  wilayas: ProviderWilaya[];
  communes: ProviderCommune[];
  stopDesks: ProviderStopDesk[];
  /**
   * Carrier commune externalId -> store commune code, for spellings the
   * matcher cannot resolve. Kept with the adapter, never in the store's
   * reference files, so those stay carrier-independent.
   */
  communeOverrides?: Record<string, string>;
}

export interface ProviderRateRequest {
  origin: { wilaya: CarrierRef };
  destination: { wilaya: CarrierRef; commune: CarrierRef };
  parcel?: ParcelDimensions;
  declaredValue?: number;
}

export interface ProviderRate {
  deliveryType: DeliveryType;
  price: number;
  estimatedDays?: { min: number; max: number } | null;
}

export interface ProviderShipmentRequest {
  /** Our order number, sent as the carrier's order reference. */
  reference: string;
  recipient: ShipmentRecipient;
  origin: { wilaya: CarrierRef };
  destination: { wilaya: CarrierRef; commune: CarrierRef };
  deliveryType: DeliveryType;
  stopDesk?: CarrierRef | null;
  codAmount: number;
  declaredValue?: number;
  freeShipping: boolean;
  productsDescription: string;
  parcel?: ParcelDimensions;
  notes?: string | null;
}

export interface ProviderShipmentResult {
  trackingNumber: string;
  /** Carrier internal id when different from the tracking number. */
  externalId?: string | null;
  labelUrl?: string | null;
  fee?: number | null;
  rawStatus?: string | null;
  raw?: unknown;
}

export type ProviderLabel =
  | { kind: 'url'; url: string }
  | { kind: 'pdf'; data: Buffer };

/** One status change reported by a carrier (webhook or tracking poll). */
export interface ProviderStatusUpdate {
  trackingNumber: string;
  rawStatus: string;
  occurredAt: Date;
  message?: string | null;
  location?: string | null;
  /** Carrier event id when available; used to drop duplicates. */
  eventId?: string | null;
  raw?: unknown;
}

/** Cash-on-delivery payment change reported by a carrier. */
export interface ProviderPaymentUpdate {
  trackingNumber: string;
  rawPaymentStatus: string;
  occurredAt: Date;
}

/** Current state of one parcel, read on demand (refresh). */
export interface ProviderParcelSnapshot {
  rawStatus?: string | null;
  rawPaymentStatus?: string | null;
  fee?: number | null;
  labelUrl?: string | null;
}

export interface WebhookRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, unknown>;
  body: unknown;
  rawBody?: Buffer;
}

export interface WebhookResult {
  /** Response the carrier expects (e.g. echoing a verification token). */
  reply?: { status: number; body: unknown };
  updates: ProviderStatusUpdate[];
  payments?: ProviderPaymentUpdate[];
}

export interface ShippingProvider {
  readonly definition: CarrierDefinition;

  /** Cheap authenticated call used by "test connection". */
  verifyCredentials(): Promise<void>;

  /** Full list of wilayas, communes and stop-desks the carrier serves. */
  fetchLocations(): Promise<ProviderLocations>;

  getRates(request: ProviderRateRequest): Promise<ProviderRate[]>;

  createShipment(request: ProviderShipmentRequest): Promise<ProviderShipmentResult>;

  cancelShipment(trackingNumber: string): Promise<void>;

  getLabel(trackingNumber: string): Promise<ProviderLabel>;

  /** Full history, oldest first. Used when a carrier has no webhooks. */
  getTracking(trackingNumber: string): Promise<ProviderStatusUpdate[]>;

  /** Maps a raw carrier status to the shared lifecycle. */
  mapStatus(rawStatus: string): ShipmentStatus;

  /**
   * Payment implied by a raw status or payment code, when the carrier encodes
   * payment that way (Ecotrack); null when it says nothing about payment.
   */
  mapPayment(rawStatus: string): ShipmentPaymentStatus | null;

  /** Current status, payment and fee of one parcel. */
  getParcel(trackingNumber: string): Promise<ProviderParcelSnapshot>;

  /**
   * Parses a webhook call. The URL token is already checked; adapters verify
   * any carrier signature here and answer verification handshakes.
   */
  handleWebhook(request: WebhookRequest): Promise<WebhookResult>;
}

export type ProviderFactory = (init: ProviderInit) => ShippingProvider;
