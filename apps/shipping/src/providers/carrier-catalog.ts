import type { CarrierCapabilities, CarrierCredentialField } from '@repo/types';
import type { CarrierDefinition } from './shipping-provider.js';

/**
 * Every shipping company the store can enable. Carriers running on the same
 * software platform share one adapter, so adding another Ecotrack company is
 * a single entry here (its subdomain + name), no new code.
 *
 * Base URLs and credential names come from each carrier's integration docs and
 * must be confirmed with a real account before `implemented` is set to true.
 */

const YALIDINE_CREDENTIALS: CarrierCredentialField[] = [
  { key: 'apiId', label: 'API ID', secret: false, required: true },
  { key: 'apiToken', label: 'API Token', secret: true, required: true },
  {
    key: 'webhookSecret',
    label: 'Webhook secret key',
    secret: true,
    required: false,
    help: 'Shown in the Yalidine dashboard when creating the webhook; used to verify X-YALIDINE-SIGNATURE.',
  },
];

const ECOTRACK_CREDENTIALS: CarrierCredentialField[] = [
  { key: 'apiToken', label: 'API Token', secret: true, required: true },
];

const FULL_CAPABILITIES: CarrierCapabilities = {
  homeDelivery: true,
  stopDesk: true,
  webhooks: true,
  labels: true,
  cancel: true,
};

/**
 * Ecotrack companies: same API, own host and API token. Add a company with
 * one line here; `implemented` stays false until it was checked live.
 */
const ECOTRACK_COMPANIES: Array<{
  code: string;
  name: string;
  subdomain: string;
  implemented: boolean;
}> = [
  // Checked live in Nov 2026.
  { code: 'anderson', name: 'Anderson Express', subdomain: 'anderson-ecommerce', implemented: true },
  // Subdomain not confirmed yet.
  { code: 'dhd', name: 'DHD Livraison', subdomain: 'dhd', implemented: false },
];

export const CARRIER_CATALOG: readonly CarrierDefinition[] = [
  {
    code: 'yalidine',
    name: 'Yalidine',
    platform: 'YALIDINE',
    baseUrl: 'https://api.yalidine.app/v1',
    credentialFields: YALIDINE_CREDENTIALS,
    capabilities: FULL_CAPABILITIES,
    implemented: true,
  },
  {
    // Same API platform as Yalidine, different host.
    code: 'guepex',
    name: 'Guepex',
    platform: 'YALIDINE',
    baseUrl: 'https://api.guepex.app/v1',
    credentialFields: YALIDINE_CREDENTIALS,
    capabilities: FULL_CAPABILITIES,
    implemented: false,
  },
  {
    code: 'zr_express',
    name: 'ZR Express',
    platform: 'ZR_EXPRESS',
    baseUrl: 'https://procolis.com/api_v1',
    credentialFields: [
      { key: 'token', label: 'Token', secret: true, required: true },
      { key: 'key', label: 'Key', secret: true, required: true },
    ],
    capabilities: { ...FULL_CAPABILITIES, webhooks: false },
    implemented: false,
  },
  {
    code: 'noest',
    name: 'Noest Express',
    platform: 'NOEST',
    baseUrl: 'https://app.noest-dz.com/api/public',
    credentialFields: [
      { key: 'userGuid', label: 'User GUID', secret: false, required: true },
      { key: 'apiToken', label: 'API Token', secret: true, required: true },
    ],
    capabilities: { ...FULL_CAPABILITIES, webhooks: false },
    implemented: false,
  },
  ...ECOTRACK_COMPANIES.map(
    ({ code, name, subdomain, implemented }): CarrierDefinition => ({
      code,
      name,
      platform: 'ECOTRACK',
      baseUrl: `https://${subdomain}.ecotrack.dz/api/v1`,
      credentialFields: ECOTRACK_CREDENTIALS,
      // No webhooks on Ecotrack: statuses are polled.
      capabilities: { ...FULL_CAPABILITIES, webhooks: false },
      implemented,
    }),
  ),
];

const BY_CODE = new Map(CARRIER_CATALOG.map((carrier) => [carrier.code, carrier]));

export function findCarrier(code: string): CarrierDefinition | undefined {
  return BY_CODE.get(code);
}
