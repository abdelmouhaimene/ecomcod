import type { ShipmentStatus } from '@repo/types';
import { BaseShippingProvider } from '../../base-provider.js';
import type { ProviderFactory } from '../../shipping-provider.js';

/** ZR Express (Procolis API). Auth: `token` + `key` headers. */
export class ZrExpressProvider extends BaseShippingProvider {
  protected readonly statusMap: Record<string, ShipmentStatus> = {};

  protected client() {
    return this.http({ token: this.credential('token'), key: this.credential('key') });
  }
}

export const createZrExpressProvider: ProviderFactory = (init) => new ZrExpressProvider(init);
