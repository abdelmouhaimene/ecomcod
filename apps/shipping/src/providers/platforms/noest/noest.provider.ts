import type { ShipmentStatus } from '@repo/types';
import { BaseShippingProvider } from '../../base-provider.js';
import type { ProviderFactory } from '../../shipping-provider.js';

/** Noest Express. Auth: `api_token` + `user_guid` sent with each request. */
export class NoestProvider extends BaseShippingProvider {
  protected readonly statusMap: Record<string, ShipmentStatus> = {};

  protected authParams() {
    return { api_token: this.credential('apiToken'), user_guid: this.credential('userGuid') };
  }
}

export const createNoestProvider: ProviderFactory = (init) => new NoestProvider(init);
