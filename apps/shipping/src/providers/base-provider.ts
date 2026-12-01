import type { ShipmentPaymentStatus, ShipmentStatus } from '@repo/types';
import { CarrierNotSupportedError } from './carrier-errors.js';
import type { CarrierHttpClient } from './carrier-http.client.js';
import type {
  CarrierDefinition,
  ProviderInit,
  ProviderLabel,
  ProviderLocations,
  ProviderParcelSnapshot,
  ProviderRate,
  ProviderRateRequest,
  ProviderShipmentRequest,
  ProviderShipmentResult,
  ProviderStatusUpdate,
  ShippingProvider,
  WebhookRequest,
  WebhookResult,
} from './shipping-provider.js';

/** Lowercase, accent-free, single-spaced key used to look raw statuses up. */
export function statusKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Default behaviour for adapters: every operation reports "not supported"
 * until the subclass overrides it, and statuses resolve through `statusMap`.
 */
export abstract class BaseShippingProvider implements ShippingProvider {
  readonly definition: CarrierDefinition;
  protected readonly credentials: Record<string, string>;
  protected readonly init: ProviderInit;

  /** Raw carrier status -> shared status. Keys go through `statusKey`. */
  protected abstract readonly statusMap: Record<string, ShipmentStatus>;

  /** Raw status or payment code -> payment status. Keys go through `statusKey`. */
  protected readonly paymentMap: Record<string, ShipmentPaymentStatus> = {};

  private normalizedStatusMap: Map<string, ShipmentStatus> | null = null;
  private normalizedPaymentMap: Map<string, ShipmentPaymentStatus> | null = null;

  constructor(init: ProviderInit) {
    this.init = init;
    this.definition = init.definition;
    this.credentials = init.credentials;
  }

  protected get code(): string {
    return this.definition.code;
  }

  /** Reads a required credential or fails with a clear message. */
  protected credential(key: string): string {
    const value = this.credentials[key]?.trim();
    if (!value) {
      throw new CarrierNotSupportedError(this.code, `Missing credential "${key}"`);
    }
    return value;
  }

  protected http(
    headers: Record<string, string>,
    options?: { minIntervalMs?: number },
  ): CarrierHttpClient {
    return this.init.createHttpClient(headers, options);
  }

  protected notSupported(operation: string): never {
    throw new CarrierNotSupportedError(
      this.code,
      `${this.definition.name}: "${operation}" is not implemented yet`,
    );
  }

  mapStatus(rawStatus: string): ShipmentStatus {
    if (!this.normalizedStatusMap) {
      this.normalizedStatusMap = new Map(
        Object.entries(this.statusMap).map(([raw, status]) => [statusKey(raw), status]),
      );
    }
    return this.normalizedStatusMap.get(statusKey(rawStatus)) ?? 'UNKNOWN';
  }

  mapPayment(rawStatus: string): ShipmentPaymentStatus | null {
    if (!this.normalizedPaymentMap) {
      this.normalizedPaymentMap = new Map(
        Object.entries(this.paymentMap).map(([raw, status]) => [statusKey(raw), status]),
      );
    }
    return this.normalizedPaymentMap.get(statusKey(rawStatus)) ?? null;
  }

  async getParcel(_trackingNumber: string): Promise<ProviderParcelSnapshot> {
    return this.notSupported('getParcel');
  }

  async verifyCredentials(): Promise<void> {
    return this.notSupported('verifyCredentials');
  }

  async fetchLocations(): Promise<ProviderLocations> {
    return this.notSupported('fetchLocations');
  }

  async getRates(_request: ProviderRateRequest): Promise<ProviderRate[]> {
    return this.notSupported('getRates');
  }

  async createShipment(_request: ProviderShipmentRequest): Promise<ProviderShipmentResult> {
    return this.notSupported('createShipment');
  }

  async cancelShipment(_trackingNumber: string): Promise<void> {
    return this.notSupported('cancelShipment');
  }

  async getLabel(_trackingNumber: string): Promise<ProviderLabel> {
    return this.notSupported('getLabel');
  }

  async getTracking(_trackingNumber: string): Promise<ProviderStatusUpdate[]> {
    return this.notSupported('getTracking');
  }

  async handleWebhook(_request: WebhookRequest): Promise<WebhookResult> {
    return this.notSupported('handleWebhook');
  }
}
