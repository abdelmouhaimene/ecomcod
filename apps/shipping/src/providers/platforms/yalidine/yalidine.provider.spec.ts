import { createHmac } from 'node:crypto';
import { DEFAULT_ACCOUNT_SETTINGS } from '../../../carriers/carriers.service.js';
import { findCarrier } from '../../carrier-catalog.js';
import { CarrierRequestError, CarrierWebhookSignatureError } from '../../carrier-errors.js';
import { CarrierHttpClient } from '../../carrier-http.client.js';
import { MemoryProviderCache } from '../../provider-cache.js';
import type { ProviderShipmentRequest } from '../../shipping-provider.js';
import { billableWeight, oversizeFee, parseYalidineDate, YalidineProvider } from './yalidine.provider.js';

type Handler = (url: URL, init: RequestInit) => { status?: number; body: unknown };

function setup(handler: Handler, credentials: Record<string, string> = {}) {
  const calls: Array<{ url: URL; init: RequestInit }> = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const { status = 200, body } = handler(url, init);
    return new Response(JSON.stringify(body), { status });
  });
  const definition = findCarrier('yalidine')!;
  const provider = new YalidineProvider({
    definition,
    credentials: { apiId: 'id-1', apiToken: 'token-1', ...credentials },
    settings: DEFAULT_ACCOUNT_SETTINGS,
    cache: new MemoryProviderCache(),
    createHttpClient: (headers) =>
      new CarrierHttpClient({
        carrierCode: 'yalidine-test',
        baseUrl: definition.baseUrl,
        headers,
        timeoutMs: 1000,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
  });
  return { provider, calls };
}

const page = <T>(data: T[], hasMore = false) => ({ has_more: hasMore, total_data: data.length, data });

describe('YalidineProvider', () => {
  it('authenticates with X-API-ID / X-API-TOKEN', async () => {
    const { provider, calls } = setup(() => ({ body: page([]) }));
    await provider.verifyCredentials();
    const headers = new Headers(calls[0].init.headers);
    expect(headers.get('x-api-id')).toBe('id-1');
    expect(headers.get('x-api-token')).toBe('token-1');
    expect(calls[0].url.pathname).toBe('/v1/wilayas/');
  });

  it('downloads every page of locations', async () => {
    const { provider, calls } = setup((url) => {
      const pageNumber = Number(url.searchParams.get('page'));
      if (url.pathname.endsWith('/wilayas/')) {
        return { body: page([{ id: 5, name: 'Batna', zone: 2, is_deliverable: 1 }]) };
      }
      if (url.pathname.endsWith('/communes/')) {
        return pageNumber === 1
          ? {
              body: page(
                [
                  { id: 519, name: 'Aïn Djasser', wilaya_id: 5, wilaya_name: 'Batna', has_stop_desk: 0, is_deliverable: 1 },
                ],
                true,
              ),
            }
          : {
              body: page([
                { id: 501, name: 'Batna', wilaya_id: 5, wilaya_name: 'Batna', has_stop_desk: 1, is_deliverable: 1 },
                { id: 599, name: 'Closed', wilaya_id: 5, wilaya_name: 'Batna', has_stop_desk: 0, is_deliverable: 0 },
              ]),
            };
      }
      return {
        body: page([
          { center_id: 50101, name: 'Agence Batna', address: 'Rue 1', gps: null, commune_id: 501, commune_name: 'Batna', wilaya_id: 5, wilaya_name: 'Batna' },
        ]),
      };
    });

    const locations = await provider.fetchLocations();
    expect(calls.filter((call) => call.url.pathname.endsWith('/communes/'))).toHaveLength(2);
    expect(locations.wilayas).toEqual([
      expect.objectContaining({ externalId: '5', name: 'Batna', officialCode: '05' }),
    ]);
    expect(locations.communes.map((commune) => [commune.externalId, commune.stopDeskAvailable])).toEqual([
      ['519', false],
      ['501', true],
    ]);
    expect(locations.stopDesks[0]).toMatchObject({ externalId: '50101', communeExternalId: '501' });
  });

  it('prices home and desk delivery with the oversize fee, caching fees', async () => {
    const { provider, calls } = setup(() => ({
      body: {
        oversize_fee: '50.00',
        cod_percentage: 0.75,
        per_commune: {
          '519': { commune_id: 519, commune_name: 'Aïn Djasser', express_home: 1000, express_desk: 850, economic_home: null, economic_desk: null },
        },
      },
    }));
    const request = {
      origin: { wilaya: { externalId: '16', name: 'Alger' } },
      destination: { wilaya: { externalId: '5', name: 'Batna' }, commune: { externalId: '519', name: 'Aïn Djasser' } },
    };

    expect(await provider.getRates(request)).toEqual([
      { deliveryType: 'HOME', price: 1000 },
      { deliveryType: 'STOP_DESK', price: 850 },
    ]);
    // 7.2 kg billable -> 3 extra kg (rounded up) x 50 DA.
    expect(await provider.getRates({ ...request, parcel: { weight: 7.2 } })).toEqual([
      { deliveryType: 'HOME', price: 1150 },
      { deliveryType: 'STOP_DESK', price: 1000 },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url.search).toContain('from_wilaya_id=16');

    const unknown = { ...request, destination: { ...request.destination, commune: { externalId: '9999', name: 'x' } } };
    expect(await provider.getRates(unknown)).toEqual([]);
  });

  describe('createShipment', () => {
    const request: ProviderShipmentRequest = {
      reference: 'ORD-1',
      recipient: { firstName: 'Amine', lastName: 'B', phone: '0555123456', phone2: '0666123456' },
      origin: { wilaya: { externalId: '16', name: 'Alger' } },
      destination: { wilaya: { externalId: '5', name: 'Batna' }, commune: { externalId: '519', name: 'Aïn Djasser' } },
      deliveryType: 'STOP_DESK',
      stopDesk: { externalId: '50101', name: 'Agence Batna' },
      codAmount: 4500,
      freeShipping: false,
      productsDescription: 'T-shirt x2',
      parcel: { weight: 2, length: 30, width: 20, height: 10 },
    };

    it('sends one parcel with Yalidine names and the full COD amount', async () => {
      const { provider, calls } = setup(() => ({
        body: { 'ORD-1': { success: true, order_id: 'ORD-1', tracking: 'yal-ABC123', import_id: 7, label: 'https://label', message: '' } },
      }));
      const result = await provider.createShipment(request);
      expect(result).toMatchObject({ trackingNumber: 'yal-ABC123', labelUrl: 'https://label', externalId: '7' });

      const body = JSON.parse(String(calls[0].init.body));
      expect(body).toEqual([
        expect.objectContaining({
          order_id: 'ORD-1',
          from_wilaya_name: 'Alger',
          to_wilaya_name: 'Batna',
          to_commune_name: 'Aïn Djasser',
          address: 'Aïn Djasser',
          contact_phone: '0555123456,0666123456',
          price: 4500,
          declared_value: 4500,
          // Shipping is already inside `price`.
          freeshipping: true,
          is_stopdesk: true,
          stopdesk_id: 50101,
          weight: 2,
        }),
      ]);
      expect(JSON.stringify(result.raw)).not.toContain('0555123456');
    });

    it('surfaces Yalidine refusals', async () => {
      const { provider } = setup(() => ({
        body: { 'ORD-1': { success: false, order_id: 'ORD-1', tracking: null, message: 'Commune introuvable' } },
      }));
      await expect(provider.createShipment(request)).rejects.toThrow('Commune introuvable');
    });

    it('rejects amounts above the Yalidine cap without calling it', async () => {
      const { provider, calls } = setup(() => ({ body: {} }));
      await expect(provider.createShipment({ ...request, codAmount: 200_000 })).rejects.toBeInstanceOf(
        CarrierRequestError,
      );
      expect(calls).toHaveLength(0);
    });
  });

  it('fails cancellation when Yalidine refuses to delete', async () => {
    const { provider } = setup(() => ({ body: [{ tracking: 'yal-1', deleted: false }] }));
    await expect(provider.cancelShipment('yal-1')).rejects.toThrow('En préparation');
  });

  it('returns tracking history oldest first with local-time dates', async () => {
    const { provider } = setup(() => ({
      body: page([
        { date_status: '2024-11-11 12:42:47', tracking: 'yal-1', status: 'Livré', reason: '', center_name: 'Agence de Guelma', wilaya_name: 'Guelma', commune_name: 'Guelma' },
        { date_status: '2024-11-11 09:45:35', tracking: 'yal-1', status: 'Sorti en livraison', reason: '', center_name: null, wilaya_name: 'Guelma', commune_name: null },
      ]),
    }));
    const history = await provider.getTracking('yal-1');
    expect(history.map((entry) => entry.rawStatus)).toEqual(['Sorti en livraison', 'Livré']);
    expect(history[1].occurredAt.toISOString()).toBe('2024-11-11T11:42:47.000Z');
    expect(history[1].location).toBe('Agence de Guelma, Guelma, Guelma');
  });

  it('maps every documented status, including spelling variants', () => {
    const { provider } = setup(() => ({ body: {} }));
    expect(provider.mapStatus('En préparation')).toBe('READY');
    expect(provider.mapStatus('Sorti en livraison')).toBe('OUT_FOR_DELIVERY');
    expect(provider.mapStatus('En attente du client')).toBe('AT_STOP_DESK');
    expect(provider.mapStatus('LIVRÉ')).toBe('DELIVERED');
    expect(provider.mapStatus('Échec livraison')).toBe('RETURNING');
    expect(provider.mapStatus('Retourné au vendeur')).toBe('RETURNED');
    expect(provider.mapStatus('Something new')).toBe('UNKNOWN');
  });

  describe('webhooks', () => {
    const body = {
      type: 'parcel_status_updated',
      events: [
        { event_id: 'e1', occurred_at: '2026-11-29 10:00:00', data: { tracking: 'yal-1', status: 'Sorti en livraison', reason: null } },
        { event_id: 'e2', occurred_at: '2026-11-29 10:00:00', data: { status: 'Livré' } },
      ],
    };
    const raw = Buffer.from(JSON.stringify(body));

    it('answers the CRC handshake with the token as plain text', async () => {
      const { provider } = setup(() => ({ body: {} }));
      const result = await provider.handleWebhook({
        method: 'GET',
        headers: {},
        query: { subscribe: '1', crc_token: 'abc123' },
        body: undefined,
      });
      expect(result).toEqual({ reply: { status: 200, body: 'abc123' }, updates: [] });
    });

    it('parses status events and skips malformed ones', async () => {
      const { provider } = setup(() => ({ body: {} }));
      const result = await provider.handleWebhook({ method: 'POST', headers: {}, query: {}, body, rawBody: raw });
      expect(result.updates).toEqual([
        expect.objectContaining({
          trackingNumber: 'yal-1',
          rawStatus: 'Sorti en livraison',
          occurredAt: new Date('2026-11-29T09:00:00.000Z'),
          message: null,
        }),
      ]);
    });

    it('turns parcel_deleted into a cancellation', async () => {
      const { provider } = setup(() => ({ body: {} }));
      const result = await provider.handleWebhook({
        method: 'POST',
        headers: {},
        query: {},
        body: { type: 'parcel_deleted', events: [{ event_id: 'e', occurred_at: '2026-11-29 10:00:00', data: { tracking: 'yal-9' } }] },
      });
      expect(result.updates[0]).toMatchObject({ trackingNumber: 'yal-9', rawStatus: 'Supprimé' });
      expect(provider.mapStatus('Supprimé')).toBe('CANCELLED');
    });

    it('verifies the signature when a webhook secret is configured', async () => {
      const { provider } = setup(() => ({ body: {} }), { webhookSecret: 'shh' });
      const hex = createHmac('sha256', 'shh').update(raw).digest('hex');
      const base64 = createHmac('sha256', 'shh').update(raw).digest('base64');
      const call = (signature?: string) =>
        provider.handleWebhook({
          method: 'POST',
          headers: signature ? { 'x-yalidine-signature': signature } : {},
          query: {},
          body,
          rawBody: raw,
        });

      await expect(call(hex)).resolves.toMatchObject({ updates: [expect.anything()] });
      await expect(call(base64)).resolves.toMatchObject({ updates: [expect.anything()] });
      await expect(call('deadbeef')).rejects.toBeInstanceOf(CarrierWebhookSignatureError);
      await expect(call()).rejects.toBeInstanceOf(CarrierWebhookSignatureError);
    });
  });
});

describe('Yalidine helpers', () => {
  it('uses the larger of real and volumetric weight', () => {
    expect(billableWeight(undefined)).toBe(1);
    expect(billableWeight({ weight: 2, length: 50, width: 40, height: 30 })).toBe(12);
    expect(oversizeFee({ weight: 5 }, 50)).toBe(0);
    expect(oversizeFee({ weight: 5.1 }, 50)).toBe(50);
  });

  it('parses Algeria local time', () => {
    expect(parseYalidineDate('2026-01-01 00:30:00').toISOString()).toBe('2025-12-31T23:30:00.000Z');
  });
});
