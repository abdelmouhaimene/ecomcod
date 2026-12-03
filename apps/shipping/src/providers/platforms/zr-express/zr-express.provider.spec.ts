import { createHmac } from 'node:crypto';
import { DEFAULT_ACCOUNT_SETTINGS } from '../../../carriers/carriers.service.js';
import { findCarrier } from '../../carrier-catalog.js';
import { CarrierRequestError, CarrierWebhookSignatureError } from '../../carrier-errors.js';
import { CarrierHttpClient } from '../../carrier-http.client.js';
import { MemoryProviderCache } from '../../provider-cache.js';
import type { ProviderShipmentRequest } from '../../shipping-provider.js';
import { toInternationalPhone, ZrExpressProvider } from './zr-express.provider.js';

type Handler = (url: URL, init: RequestInit) => { status?: number; body: unknown };

const TENANT = '11111111-2222-4333-8444-555555555555';
const WILAYA = 'aaaaaaaa-0000-4000-8000-000000000016';
const COMMUNE = 'cccccccc-0000-4000-8000-000000001601';
const PARCEL_ID = 'pppppppp-0000-4000-8000-000000000001';

function setup(handler: Handler, credentials: Record<string, string> = {}) {
  const calls: Array<{ url: URL; init: RequestInit; body: unknown }> = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const { status = 200, body } = handler(url, init);
    return new Response(JSON.stringify(body), { status });
  });
  const definition = findCarrier('zr_express')!;
  const provider = new ZrExpressProvider({
    definition,
    credentials: { tenantId: TENANT, apiKey: 'secret-key', ...credentials },
    settings: DEFAULT_ACCOUNT_SETTINGS,
    cache: new MemoryProviderCache(),
    createHttpClient: (headers) =>
      new CarrierHttpClient({
        carrierCode: 'zr-test',
        baseUrl: definition.baseUrl,
        headers,
        timeoutMs: 1000,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
  });
  return { provider, calls };
}

const path = (url: URL) => url.pathname.replace('/api/v1/', '');

const shipment = (overrides: Partial<ProviderShipmentRequest> = {}): ProviderShipmentRequest => ({
  reference: 'ORD-1',
  recipient: { firstName: 'Amine', lastName: 'B', phone: '0550123456', phone2: null } as ProviderShipmentRequest['recipient'],
  origin: { wilaya: { externalId: WILAYA, name: 'Alger' } },
  destination: { wilaya: { externalId: WILAYA, name: 'Alger' }, commune: { externalId: COMMUNE, name: 'Alger Centre' } },
  deliveryType: 'HOME',
  codAmount: 3200,
  freeShipping: false,
  productsDescription: 'Mini Datashow × 1',
  ...overrides,
});

describe('ZrExpressProvider', () => {
  it('calls the ZR platform with the tenant and API key headers', async () => {
    const { provider, calls } = setup(() => ({ body: { id: 'u1' } }));
    await provider.verifyCredentials();
    expect(calls[0].url.href).toBe('https://api.zrexpress.app/api/v1/users/profile');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers['X-Tenant']).toBe(TENANT);
    expect(headers['X-Api-Key']).toBe('secret-key');
  });

  it('formats Algerian phone numbers as international', () => {
    expect(toInternationalPhone('0550123456')).toBe('+213550123456');
    expect(toInternationalPhone('213550123456')).toBe('+213550123456');
    expect(toInternationalPhone('+213 550 12 34 56')).toBe('+213550123456');
    expect(toInternationalPhone('00213550123456')).toBe('+213550123456');
  });

  it('reads wilayas, communes and pickup points across pages', async () => {
    const { provider, calls } = setup((url, init) => {
      const body = JSON.parse(String(init.body));
      if (path(url) === 'territories/search') {
        return body.pageNumber === 1
          ? { body: { items: [{ id: WILAYA, code: 16, name: 'Alger', level: 'wilaya', parentId: null }], hasNext: true } }
          : {
              body: {
                items: [
                  { id: COMMUNE, code: 1601, name: 'Alger Centre', level: 'commune', parentId: WILAYA, delivery: { hasHomeDelivery: true, hasPickupPoint: true } },
                  { id: 'orphan', name: 'Nowhere', level: 'commune', parentId: 'unknown' },
                ],
                hasNext: false,
              },
            };
      }
      return {
        body: {
          items: [
            { id: 'desk-1', name: 'Bureau Alger', type: 'stopdesk', address: { cityTerritoryId: WILAYA, districtTerritoryId: COMMUNE, street: 'Rue 1', district: 'Alger Centre' } },
            { id: 'hub-1', name: 'Tri', type: 'sorting-center-hub', isPickupPoint: false, address: { cityTerritoryId: WILAYA } },
          ],
          hasNext: false,
        },
      };
    });
    const locations = await provider.fetchLocations();
    expect(calls.map((call) => path(call.url))).toEqual(['territories/search', 'territories/search', 'hubs/search']);
    expect(locations.wilayas).toEqual([expect.objectContaining({ externalId: WILAYA, name: 'Alger', officialCode: '16' })]);
    expect(locations.communes).toEqual([
      expect.objectContaining({ externalId: COMMUNE, wilayaExternalId: WILAYA, homeAvailable: true, stopDeskAvailable: true }),
    ]);
    expect(locations.stopDesks).toEqual([
      expect.objectContaining({ externalId: 'desk-1', wilayaExternalId: WILAYA, communeExternalId: COMMUNE, address: 'Rue 1, Alger Centre' }),
    ]);
  });

  it('prices home and pickup-point delivery, preferring a commune price', async () => {
    const { provider, calls } = setup(() => ({
      body: {
        rates: [
          { toTerritoryId: WILAYA, deliveryPrices: [{ deliveryType: 'home', price: 600 }, { deliveryType: 'pickup-point', price: 400 }] },
          { toTerritoryId: COMMUNE, deliveryPrices: [{ deliveryType: 'home', price: 500 }, { deliveryType: 'pickup-point', price: 0 }] },
        ],
      },
    }));
    const request = shipment();
    const rates = await provider.getRates({ origin: request.origin, destination: request.destination });
    expect(rates).toEqual([{ deliveryType: 'HOME', price: 500 }]);
    await provider.getRates({ origin: request.origin, destination: request.destination });
    expect(calls).toHaveLength(1); // cached
  });

  it('creates a ready-to-ship parcel and returns its tracking number', async () => {
    const { provider, calls } = setup((url) => {
      if (path(url) === 'workflows/search') {
        return { body: { items: [{ isDefault: true, states: [{ id: 'state-ready', name: 'pret_a_expedier' }] }], hasNext: false } };
      }
      if (path(url) === 'parcels') return { status: 201, body: { id: PARCEL_ID } };
      return { body: { id: PARCEL_ID, trackingNumber: '16-ABC-DZ', deliveryPrice: 600, state: { name: 'pret_a_expedier' } } };
    });
    const result = await provider.createShipment(shipment());
    expect(result).toMatchObject({ trackingNumber: '16-ABC-DZ', externalId: PARCEL_ID, fee: 600, rawStatus: 'pret_a_expedier' });
    const create = calls.find((call) => path(call.url) === 'parcels')!;
    expect(create.init.method).toBe('POST');
    expect(create.body).toMatchObject({
      customer: { name: 'Amine B', phone: { number1: '+213550123456' } },
      deliveryAddress: { cityTerritoryId: WILAYA, districtTerritoryId: COMMUNE },
      deliveryType: 'home',
      amount: 3200,
      description: 'Mini Datashow × 1',
      externalId: 'ORD-1',
      stateId: 'state-ready',
      orderedProducts: [{ quantity: 1, unitPrice: 3200, stockType: 'none' }],
    });
    expect(create.body).not.toHaveProperty('hubId');
    expect(path(calls.at(-1)!.url)).toBe(`parcels/${PARCEL_ID}`);
    expect(JSON.stringify(result.raw)).not.toContain('550123456');
  });

  it('sends the pickup point for stop-desk parcels and works without the workflow', async () => {
    const { provider, calls } = setup((url) => {
      if (path(url) === 'workflows/search') return { status: 403, body: { title: 'Forbidden' } };
      if (path(url) === 'parcels') return { status: 201, body: { id: PARCEL_ID } };
      return { body: { id: PARCEL_ID, trackingNumber: '16-XYZ-DZ' } };
    });
    await provider.createShipment(shipment({ deliveryType: 'STOP_DESK', stopDesk: { externalId: 'desk-1', name: 'Bureau' } }));
    const create = calls.find((call) => path(call.url) === 'parcels')!;
    expect(create.body).toMatchObject({ deliveryType: 'pickup-point', hubId: 'desk-1' });
    expect(create.body).not.toHaveProperty('stateId');
  });

  it("surfaces ZR's validation messages", async () => {
    const { provider } = setup((url) => {
      if (path(url) === 'workflows/search') return { body: { items: [], hasNext: false } };
      return {
        status: 400,
        body: { title: 'General.Validation', detail: 'One or more validation errors occurred', errors: [{ description: 'Customer phone is invalid.' }] },
      };
    });
    await expect(provider.createShipment(shipment())).rejects.toThrow('ZR Express refused the order: Customer phone is invalid.');
  });

  it('cancels by tracking number and reports refusals', async () => {
    const ok = setup(() => ({ body: { successCount: 1, failureCount: 0 } }));
    await ok.provider.cancelShipment('16-ABC-DZ');
    expect(ok.calls[0].init.method).toBe('DELETE');
    expect(path(ok.calls[0].url)).toBe('parcels/bulk/by-tracking-number');
    expect(ok.calls[0].body).toEqual({ trackingNumbers: ['16-ABC-DZ'] });

    const refused = setup(() => ({
      status: 400,
      body: { successCount: 0, failureCount: 1, failures: [{ trackingNumber: '16-ABC-DZ', errorMessage: 'Parcel already dispatched' }] },
    }));
    const error = await refused.provider.cancelShipment('16-ABC-DZ').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CarrierRequestError);
    expect((error as Error).message).toBe('ZR Express cannot cancel this order: Parcel already dispatched');
  });

  it('returns the label file URL', async () => {
    const { provider, calls } = setup(() => ({
      body: { parcelLabelFiles: [{ trackingNumber: '16-ABC-DZ', fileUrl: 'https://files.zr/label.html?sas=1' }], failedTrackingNumbers: [] },
    }));
    expect(await provider.getLabel('16-ABC-DZ')).toEqual({ kind: 'url', url: 'https://files.zr/label.html?sas=1' });
    expect(calls[0].body).toEqual({ trackingNumbers: ['16-ABC-DZ'] });
  });

  it('reads the state history oldest first and maps statuses', async () => {
    const { provider, calls } = setup((url) =>
      path(url) === `parcels/${PARCEL_ID}/state-history`
        ? {
            body: [
              { id: 'h2', createdAt: '2026-12-02T10:00:00Z', newState: { name: 'sortie_en_livraison' }, situations: [{ situationName: 'Ne répond pas 1' }] },
              { id: 'h1', createdAt: '2026-12-01T10:00:00Z', newState: { name: 'pret_a_expedier' }, location: { hubName: 'Hub Alger' } },
            ],
          }
        : { body: { id: PARCEL_ID, trackingNumber: '16-ABC-DZ', state: { name: 'sortie_en_livraison' } } },
    );
    const history = await provider.getTracking('16-ABC-DZ');
    expect(path(calls[0].url)).toBe('parcels/16-ABC-DZ');
    expect(history.map((entry) => [entry.rawStatus, entry.message, entry.location])).toEqual([
      ['pret_a_expedier', null, 'Hub Alger'],
      ['sortie_en_livraison', 'Ne répond pas 1', null],
    ]);
    expect(provider.mapStatus('pret_a_expedier')).toBe('READY');
    expect(provider.mapStatus('sortie_en_livraison')).toBe('OUT_FOR_DELIVERY');
    expect(provider.mapStatus('livre')).toBe('DELIVERED');
    expect(provider.mapPayment('encaisse')).toBe('COLLECTED');
  });

  describe('webhooks', () => {
    const secretBytes = Buffer.from('zr-webhook-secret-bytes');
    const secret = `whsec_${secretBytes.toString('base64')}`;
    const payload = {
      eventType: 'parcel.state.updated',
      occurredAt: '2026-12-03T10:30:00Z',
      data: { id: PARCEL_ID, trackingNumber: '16-ABC-DZ', state: { name: 'livre' }, situation: null },
    };
    const sign = (raw: Buffer, id = 'msg_1', timestamp = String(Math.floor(Date.now() / 1000))) => ({
      'svix-id': id,
      'svix-timestamp': timestamp,
      'svix-signature': `v1,${createHmac('sha256', secretBytes).update(`${id}.${timestamp}.`).update(raw).digest('base64')}`,
    });

    it('accepts a correctly signed state update', async () => {
      const { provider } = setup(() => ({ body: null }), { webhookSecret: secret });
      const rawBody = Buffer.from(JSON.stringify(payload));
      const result = await provider.handleWebhook({ method: 'POST', headers: sign(rawBody), query: {}, body: payload, rawBody });
      expect(result.updates).toEqual([
        expect.objectContaining({ trackingNumber: '16-ABC-DZ', rawStatus: 'livre', eventId: 'msg_1' }),
      ]);
      expect(result.updates[0].occurredAt.toISOString()).toBe('2026-12-03T10:30:00.000Z');
    });

    it('rejects a bad or stale signature', async () => {
      const { provider } = setup(() => ({ body: null }), { webhookSecret: secret });
      const rawBody = Buffer.from(JSON.stringify(payload));
      const tampered = Buffer.from(JSON.stringify({ ...payload, data: { ...payload.data, state: { name: 'annule' } } }));
      await expect(
        provider.handleWebhook({ method: 'POST', headers: sign(rawBody), query: {}, body: payload, rawBody: tampered }),
      ).rejects.toBeInstanceOf(CarrierWebhookSignatureError);
      const old = String(Math.floor(Date.now() / 1000) - 3600);
      await expect(
        provider.handleWebhook({ method: 'POST', headers: sign(rawBody, 'msg_2', old), query: {}, body: payload, rawBody }),
      ).rejects.toThrow('Webhook timestamp too old');
    });

    it('ignores events without a state', async () => {
      const { provider } = setup(() => ({ body: null }));
      const body = { eventType: 'parcel.isReturn.updated', data: { id: PARCEL_ID, trackingNumber: '16-ABC-DZ' } };
      expect(await provider.handleWebhook({ method: 'POST', headers: {}, query: {}, body })).toEqual({ updates: [] });
    });
  });
});
