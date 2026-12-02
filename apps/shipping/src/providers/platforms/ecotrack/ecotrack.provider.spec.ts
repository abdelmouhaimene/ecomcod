import { DEFAULT_ACCOUNT_SETTINGS } from '../../../carriers/carriers.service.js';
import { findCarrier } from '../../carrier-catalog.js';
import { CarrierAuthError, CarrierRequestError } from '../../carrier-errors.js';
import { CarrierHttpClient } from '../../carrier-http.client.js';
import { MemoryProviderCache } from '../../provider-cache.js';
import type { ProviderShipmentRequest } from '../../shipping-provider.js';
import {
  communeId,
  deskId,
  EcotrackProvider,
  parseEcotrackDate,
  weightSurcharge,
} from './ecotrack.provider.js';

type Handler = (url: URL, init: RequestInit) => { status?: number; body: unknown; raw?: Buffer };

function setup(handler: Handler) {
  const calls: Array<{ url: URL; init: RequestInit }> = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const { status = 200, body, raw } = handler(url, init);
    return new Response(raw ? new Uint8Array(raw) : JSON.stringify(body), { status });
  });
  const definition = findCarrier('anderson')!;
  const provider = new EcotrackProvider({
    definition,
    credentials: { apiToken: 'tok-123456789' },
    settings: DEFAULT_ACCOUNT_SETTINGS,
    cache: new MemoryProviderCache(),
    createHttpClient: (headers) =>
      new CarrierHttpClient({
        carrierCode: 'anderson-test',
        baseUrl: definition.baseUrl,
        headers,
        timeoutMs: 1000,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
  });
  return { provider, calls };
}

const FEES = {
  livraison: [
    { wilaya_id: 5, tarif: '700', tarif_stopdesk: '450' },
    { wilaya_id: 16, tarif: '600', tarif_stopdesk: '0' },
  ],
  poids: {
    livraison: {
      surfacturation_a_domicile_DA: '50',
      surfacturation_stopdesk_DA: '40',
      pour_chaque_KG: '1.00',
      a_partir_de_KG: '5.00',
    },
  },
};

const route = (destination: string) => ({
  origin: { wilaya: { externalId: '19', name: 'Sétif' } },
  destination: {
    wilaya: { externalId: destination, name: 'x' },
    commune: { externalId: communeId(destination, 'Batna'), name: 'Batna' },
  },
});

describe('EcotrackProvider', () => {
  it('targets the company host and sends the bearer token', async () => {
    const { provider, calls } = setup(() => ({ body: { success: true, message: 'VALID_TOKEN' } }));
    await provider.verifyCredentials();
    expect(calls[0].url.href).toBe(
      'https://anderson-ecommerce.ecotrack.dz/api/v1/validate/token?api_token=tok-123456789',
    );
    expect(new Headers(calls[0].init.headers).get('authorization')).toBe('Bearer tok-123456789');
  });

  it('reports a refused token as an auth error', async () => {
    const { provider } = setup(() => ({ body: { success: false, message: 'INVALID_TOKEN' } }));
    await expect(provider.verifyCredentials()).rejects.toBeInstanceOf(CarrierAuthError);
  });

  it('maps locations with synthetic ids and skips inactive communes', async () => {
    const { provider } = setup((url) => {
      if (url.pathname.endsWith('/get/wilayas')) return { body: [{ wilaya_id: 5, wilaya_name: 'Batna' }] };
      if (url.pathname.endsWith('/get/communes')) {
        // Ecotrack sometimes returns an object keyed "0", "1", ...
        return {
          body: {
            0: { nom: 'Batna', wilaya_id: 5, code_postal: '0501', has_stop_desk: 1, is_active: 1 },
            1: { nom: 'Closed', wilaya_id: 5, code_postal: null, has_stop_desk: 0, is_active: 0 },
          },
        };
      }
      return {
        body: {
          other_desks: [
            { name: '05 - Station Batna', code_wilaya: '5', wilaya: 'Batna', commune: 'Batna', adresse: 'Rue 1' },
            { name: '03 - Station Laghouat', code_wilaya: '3', wilaya: 'Laghouat', commune: null, adresse: null },
          ],
        },
      };
    });
    const locations = await provider.fetchLocations();
    expect(locations.wilayas).toEqual([expect.objectContaining({ externalId: '5', officialCode: '05' })]);
    expect(locations.communes).toEqual([
      expect.objectContaining({ externalId: '5|Batna', wilayaExternalId: '5', stopDeskAvailable: true }),
    ]);
    expect(locations.stopDesks.map((desk) => [desk.externalId, desk.communeExternalId])).toEqual([
      ['5|Batna|05 - Station Batna', '5|Batna'],
      ['3||03 - Station Laghouat', null],
    ]);
  });

  it('prices by destination wilaya with the weight surcharge, and caches fees', async () => {
    const { provider, calls } = setup(() => ({ body: FEES }));
    expect(await provider.getRates(route('5'))).toEqual([
      { deliveryType: 'HOME', price: 700 },
      { deliveryType: 'STOP_DESK', price: 450 },
    ]);
    expect(await provider.getRates({ ...route('5'), parcel: { weight: 6.5 } })).toEqual([
      { deliveryType: 'HOME', price: 800 },
      { deliveryType: 'STOP_DESK', price: 530 },
    ]);
    // A 0 stop-desk price means "not offered".
    expect(await provider.getRates(route('16'))).toEqual([{ deliveryType: 'HOME', price: 600 }]);
    expect(await provider.getRates(route('54'))).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  describe('createShipment', () => {
    const request: ProviderShipmentRequest = {
      reference: 'ORD-9',
      recipient: { firstName: 'Sara', lastName: 'K', phone: '0555000000' },
      origin: { wilaya: { externalId: '19', name: 'Sétif' } },
      destination: {
        wilaya: { externalId: '5', name: 'Batna' },
        commune: { externalId: '5|Aïn Djasser', name: 'Aïn Djasser' },
      },
      deliveryType: 'HOME',
      codAmount: 3200,
      freeShipping: false,
      productsDescription: 'Robe',
    };

    it('sends the order as query params with the commune name', async () => {
      const { provider, calls } = setup(() => ({ body: { success: true, tracking: 'ECO123' } }));
      const result = await provider.createShipment(request);
      expect(result.trackingNumber).toBe('ECO123');
      const query = Object.fromEntries(calls[0].url.searchParams);
      expect(calls[0].init.method).toBe('POST');
      expect(query).toMatchObject({
        reference: 'ORD-9',
        nom_client: 'Sara K',
        telephone: '0555000000',
        commune: 'Aïn Djasser',
        adresse: 'Aïn Djasser',
        code_wilaya: '5',
        montant: '3200',
        type: '1',
        stop_desk: '0',
      });
      expect(query.telephone_2).toBeUndefined();
    });

    it('ships stop-desk orders to the chosen desk commune', async () => {
      const { provider, calls } = setup(() => ({ body: { success: true, tracking: 'ECO124' } }));
      await provider.createShipment({
        ...request,
        deliveryType: 'STOP_DESK',
        stopDesk: { externalId: deskId('5', 'Batna', '05 - Station Batna'), name: '05 - Station Batna' },
      });
      const query = Object.fromEntries(calls[0].url.searchParams);
      expect(query).toMatchObject({ stop_desk: '1', commune: 'Batna', code_wilaya: '5' });
    });

    it('explains validation errors', async () => {
      const { provider } = setup(() => ({
        status: 422,
        body: { message: 'The given data was invalid.', errors: { commune: ['Commune mal écrite, ou désactivée.'] } },
      }));
      await expect(provider.createShipment(request)).rejects.toThrow('Commune mal écrite');
    });

    it('reports business refusals', async () => {
      const { provider } = setup(() => ({
        body: { success: false, error: 10002, message: 'Pas de livraison pour la wilaya sélectionnée' },
      }));
      await expect(provider.createShipment(request)).rejects.toBeInstanceOf(CarrierRequestError);
    });
  });

  it('downloads labels as PDF bytes', async () => {
    const pdf = Buffer.from('%PDF-1.4 fake');
    const { provider } = setup(() => ({ body: null, raw: pdf }));
    const label = await provider.getLabel('ECO1');
    expect(label.kind).toBe('pdf');
    expect(label.kind === 'pdf' && label.data.equals(pdf)).toBe(true);
  });

  it('reads tracking activity oldest first and maps codes', async () => {
    const { provider } = setup(() => ({
      body: {
        activity: [
          { date: '2026-11-20', time: '14:05', status: 'livred' },
          { date: '2026-11-19', time: '09:00:00', status: 'dispatched_to_driver', scanLocation: 'Batna' },
        ],
      },
    }));
    const history = await provider.getTracking('ECO1');
    expect(history.map((entry) => entry.rawStatus)).toEqual(['dispatched_to_driver', 'livred']);
    expect(history[1].occurredAt.toISOString()).toBe('2026-11-20T13:05:00.000Z');
    expect(provider.mapStatus('dispatched_to_driver')).toBe('OUT_FOR_DELIVERY');
    expect(provider.mapStatus('Return_received')).toBe('RETURNED');
    expect(provider.mapStatus('paye_et_archive')).toBe('DELIVERED');
  });

  it('refuses cancellation of shipped orders', async () => {
    const { provider } = setup(() => ({ body: { success: false, error: 10001, message: 'Commande non modifiable' } }));
    await expect(provider.cancelShipment('ECO1')).rejects.toThrow('Commande non modifiable');
  });

  it('reads the {"delete": ...} reply of Ecotrack instances', async () => {
    const ok = setup(() => ({ body: { delete: 'success' } }));
    await expect(ok.provider.cancelShipment('ECO1')).resolves.toBeUndefined();
    const refused = setup(() => ({ body: { delete: 'fail' } }));
    await expect(refused.provider.cancelShipment('ECO1')).rejects.toThrow('refused by the carrier');
  });
});

describe('Ecotrack helpers', () => {
  it('computes weight surcharge per started kg above the threshold', () => {
    const rule = FEES.poids.livraison;
    expect(weightSurcharge({ weight: 5 }, rule, 'HOME')).toBe(0);
    expect(weightSurcharge({ weight: 5.2 }, rule, 'HOME')).toBe(50);
    expect(weightSurcharge(undefined, rule, 'HOME')).toBe(0);
  });

  it('parses several date formats as Algeria time', () => {
    expect(parseEcotrackDate('20-11-2026', '10:00').toISOString()).toBe('2026-11-20T09:00:00.000Z');
    expect(parseEcotrackDate('2026-11-20 10:00:00').toISOString()).toBe('2026-11-19T23:00:00.000Z');
  });
});
