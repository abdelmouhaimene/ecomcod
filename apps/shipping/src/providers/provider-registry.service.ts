import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CarrierAccountSettings, CarrierPlatform } from '@repo/types';
import { BaseShippingProvider } from './base-provider.js';
import { CARRIER_CATALOG, findCarrier, resolveBaseUrl } from './carrier-catalog.js';
import { CarrierHttpClient } from './carrier-http.client.js';
import { MemoryProviderCache, type ProviderCache } from './provider-cache.js';
import { createEcotrackProvider } from './platforms/ecotrack/ecotrack.provider.js';
import { createYalidineProvider } from './platforms/yalidine/yalidine.provider.js';
import { createZrExpressProvider } from './platforms/zr-express/zr-express.provider.js';
import type { CarrierDefinition, ProviderFactory, ShippingProvider } from './shipping-provider.js';

/** Platform whose adapter is not written yet: every call reports "not supported". */
class UpcomingProvider extends BaseShippingProvider {
  protected readonly statusMap = {};
}
const createUpcomingProvider: ProviderFactory = (init) => new UpcomingProvider(init);

/** One adapter per platform; a new platform only needs an entry here. */
const FACTORIES: Record<CarrierPlatform, ProviderFactory> = {
  YALIDINE: createYalidineProvider,
  ECOTRACK: createEcotrackProvider,
  ZR_EXPRESS: createZrExpressProvider,
  NOEST: createUpcomingProvider,
  ZIMOU: createUpcomingProvider,
  MAYSTRO: createUpcomingProvider,
};

export interface ProviderAccountInput {
  credentials: Record<string, string>;
  settings: CarrierAccountSettings;
}

@Injectable()
export class ProviderRegistry {
  private readonly timeoutMs: number;
  readonly cache: ProviderCache = new MemoryProviderCache();

  constructor(config: ConfigService) {
    this.timeoutMs = config.get<number>('CARRIER_HTTP_TIMEOUT_MS') ?? 15000;
  }

  catalog(): readonly CarrierDefinition[] {
    return CARRIER_CATALOG;
  }

  definition(code: string): CarrierDefinition {
    const definition = findCarrier(code);
    if (!definition) throw new NotFoundException(`Unknown carrier "${code}"`);
    return definition;
  }

  /** Builds an adapter bound to one account's credentials and settings. */
  create(code: string, account: ProviderAccountInput): ShippingProvider {
    const definition = this.definition(code);
    const baseUrl = resolveBaseUrl(definition, account.credentials, account.settings.baseUrl);
    return FACTORIES[definition.platform]({
      definition,
      credentials: account.credentials,
      settings: account.settings,
      cache: this.cache,
      createHttpClient: (headers, options) => {
        if (!baseUrl) throw new BadRequestException(`Set the API URL of ${definition.name} first.`);
        return new CarrierHttpClient({
          carrierCode: definition.code,
          baseUrl,
          headers,
          timeoutMs: this.timeoutMs,
          minIntervalMs: options?.minIntervalMs,
        });
      },
    });
  }
}
