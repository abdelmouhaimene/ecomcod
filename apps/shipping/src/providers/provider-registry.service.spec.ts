import type { ConfigService } from '@nestjs/config';
import { CARRIER_PLATFORMS } from '@repo/types';
import { DEFAULT_ACCOUNT_SETTINGS } from '../carriers/carriers.service.js';
import { BaseShippingProvider } from './base-provider.js';
import { CARRIER_CATALOG, normalizeCredentials, normalizeEcotrackUrl, resolveBaseUrl } from './carrier-catalog.js';
import { CarrierNotSupportedError } from './carrier-errors.js';
import { ProviderRegistry } from './provider-registry.service.js';

const registry = new ProviderRegistry({ get: () => 1000 } as unknown as ConfigService);

describe('carrier catalog', () => {
  it('has unique codes and only known platforms', () => {
    const codes = CARRIER_CATALOG.map((carrier) => carrier.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const carrier of CARRIER_CATALOG) {
      expect(CARRIER_PLATFORMS).toContain(carrier.platform);
      // Ecotrack companies without a known address get it from the account.
      if (carrier.baseUrl) expect(carrier.baseUrl).toMatch(/^https:\/\//);
      else expect(carrier.credentialFields.find((field) => field.key === 'apiUrl')?.required).toBe(true);
    }
  });

  it('includes the first target carriers', () => {
    expect(CARRIER_CATALOG.map((carrier) => carrier.code)).toEqual(
      expect.arrayContaining(['yalidine', 'zr_express', 'anderson', 'dhd', 'ba_consult', 'noest', 'zimou', 'maystro']),
    );
  });

  it('lists NOEST, Zimou and Maystro as coming soon on their own platforms', () => {
    for (const code of ['noest', 'zimou', 'maystro']) {
      const carrier = CARRIER_CATALOG.find((entry) => entry.code === code)!;
      expect(carrier.platform).not.toBe('ECOTRACK');
      expect(carrier.implemented).toBe(false);
    }
  });

  it('configures every Ecotrack company the same way: API URL + API key', () => {
    const ecotrack = CARRIER_CATALOG.filter((carrier) => carrier.platform === 'ECOTRACK');
    expect(ecotrack.map((carrier) => carrier.code).sort()).toEqual(['anderson', 'ba_consult', 'dhd']);
    for (const carrier of ecotrack) {
      expect(carrier.credentialFields.map((field) => field.key)).toEqual(['apiUrl', 'apiToken']);
      expect(carrier.implemented).toBe(true);
    }
  });
});

describe('Ecotrack addresses', () => {
  const dhd = CARRIER_CATALOG.find((carrier) => carrier.code === 'dhd')!;
  const anderson = CARRIER_CATALOG.find((carrier) => carrier.code === 'anderson')!;

  it('accepts what the owner pastes and keeps only the origin', () => {
    expect(normalizeEcotrackUrl('dhd.ecotrack.dz')).toBe('https://dhd.ecotrack.dz');
    expect(normalizeEcotrackUrl(' https://dhd.ecotrack.dz/ ')).toBe('https://dhd.ecotrack.dz');
    expect(normalizeEcotrackUrl('https://dhd.ecotrack.dz/api/v1/get/wilayas')).toBe('https://dhd.ecotrack.dz');
    expect(normalizeEcotrackUrl('http://dhd.ecotrack.dz')).toBeNull();
    expect(normalizeEcotrackUrl('not a url')).toBeNull();
    expect(normalizeEcotrackUrl('localhost')).toBeNull();
  });

  it('stores the cleaned address and refuses a bad one', () => {
    expect(normalizeCredentials(dhd, { apiUrl: 'dhd.ecotrack.dz/', apiToken: 't' })).toEqual({
      apiUrl: 'https://dhd.ecotrack.dz',
      apiToken: 't',
    });
    expect(() => normalizeCredentials(dhd, { apiUrl: 'ftp://x', apiToken: 't' })).toThrow('not a valid https address');
  });

  it('uses the account address first, then the known default', () => {
    expect(resolveBaseUrl(dhd, { apiUrl: 'https://dhd.ecotrack.dz' }, null)).toBe('https://dhd.ecotrack.dz/api/v1');
    expect(resolveBaseUrl(dhd, {}, null)).toBe('');
    expect(resolveBaseUrl(anderson, {}, null)).toBe('https://anderson-ecommerce.ecotrack.dz/api/v1');
    expect(resolveBaseUrl(anderson, { apiUrl: 'https://other.ecotrack.dz' }, null)).toBe('https://other.ecotrack.dz/api/v1');
  });
});

describe('ProviderRegistry', () => {
  it('builds an adapter for every carrier', () => {
    for (const carrier of CARRIER_CATALOG) {
      const provider = registry.create(carrier.code, {
        credentials: { apiUrl: 'https://company.ecotrack.dz' },
        settings: DEFAULT_ACCOUNT_SETTINGS,
      });
      expect(provider).toBeInstanceOf(BaseShippingProvider);
      expect(provider.definition.code).toBe(carrier.code);
    }
  });

  it('asks for the API URL before calling a company without one', async () => {
    const provider = registry.create('dhd', { credentials: { apiToken: 't' }, settings: DEFAULT_ACCOUNT_SETTINGS });
    await expect(provider.verifyCredentials()).rejects.toThrow('Set the API URL of DHD Livraison first.');
  });

  it('rejects unknown carriers', () => {
    expect(() => registry.definition('nope')).toThrow('Unknown carrier');
  });

  it('reports unimplemented operations with a typed error', async () => {
    const provider = registry.create('maystro', { credentials: {}, settings: DEFAULT_ACCOUNT_SETTINGS });
    await expect(provider.fetchLocations()).rejects.toBeInstanceOf(CarrierNotSupportedError);
    expect(provider.mapStatus('whatever')).toBe('UNKNOWN');
  });

  it('asks for missing ZR Express credentials before calling', async () => {
    const provider = registry.create('zr_express', { credentials: { apiKey: 'k' }, settings: DEFAULT_ACCOUNT_SETTINGS });
    await expect(provider.verifyCredentials()).rejects.toThrow('Missing credential "tenantId"');
  });
});
