import type { ConfigService } from '@nestjs/config';
import { CARRIER_PLATFORMS } from '@repo/types';
import { DEFAULT_ACCOUNT_SETTINGS } from '../carriers/carriers.service.js';
import { BaseShippingProvider } from './base-provider.js';
import { CARRIER_CATALOG } from './carrier-catalog.js';
import { CarrierNotSupportedError } from './carrier-errors.js';
import { ProviderRegistry } from './provider-registry.service.js';

const registry = new ProviderRegistry({ get: () => 1000 } as unknown as ConfigService);

describe('carrier catalog', () => {
  it('has unique codes and only known platforms', () => {
    const codes = CARRIER_CATALOG.map((carrier) => carrier.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const carrier of CARRIER_CATALOG) {
      expect(CARRIER_PLATFORMS).toContain(carrier.platform);
      expect(carrier.baseUrl).toMatch(/^https:\/\//);
    }
  });

  it('includes the first target carriers', () => {
    expect(CARRIER_CATALOG.map((carrier) => carrier.code)).toEqual(
      expect.arrayContaining(['yalidine', 'zr_express', 'noest', 'anderson']),
    );
  });
});

describe('ProviderRegistry', () => {
  it('builds an adapter for every carrier', () => {
    for (const carrier of CARRIER_CATALOG) {
      const provider = registry.create(carrier.code, {
        credentials: {},
        settings: DEFAULT_ACCOUNT_SETTINGS,
      });
      expect(provider).toBeInstanceOf(BaseShippingProvider);
      expect(provider.definition.code).toBe(carrier.code);
    }
  });

  it('rejects unknown carriers', () => {
    expect(() => registry.definition('nope')).toThrow('Unknown carrier');
  });

  it('reports unimplemented operations with a typed error', async () => {
    const provider = registry.create('noest', { credentials: {}, settings: DEFAULT_ACCOUNT_SETTINGS });
    await expect(provider.fetchLocations()).rejects.toBeInstanceOf(CarrierNotSupportedError);
    expect(provider.mapStatus('whatever')).toBe('UNKNOWN');
  });
});
