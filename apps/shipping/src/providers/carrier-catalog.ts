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

/**
 * Every Ecotrack company is configured the same way: the company's Ecotrack
 * address and the API key from its dashboard. The key name `apiToken` is kept
 * so accounts saved before the URL field existed still work.
 */
function ecotrackCredentials(defaultUrl: string | null): CarrierCredentialField[] {
  return [
    {
      key: 'apiUrl',
      label: 'API URL',
      secret: false,
      // A company with a known address works without it.
      required: defaultUrl === null,
      help: defaultUrl
        ? `Ecotrack address of the company. Default: ${defaultUrl}`
        : 'Ecotrack address of the company, e.g. https://company.ecotrack.dz',
    },
    {
      key: 'apiToken',
      label: 'API key',
      secret: true,
      required: true,
      help: 'Ecotrack dashboard > Settings > API (Bearer token).',
    },
  ];
}

const FULL_CAPABILITIES: CarrierCapabilities = {
  homeDelivery: true,
  stopDesk: true,
  webhooks: true,
  labels: true,
  cancel: true,
};

/**
 * Ecotrack companies: same API and adapter, each with its own address and API
 * key, both entered in the dashboard. Adding a company is one line here.
 * `defaultUrl` is only set when the company's address is known for sure.
 */
const ECOTRACK_COMPANIES: Array<{ code: string; name: string; defaultUrl: string | null }> = [
  // Checked live in Nov 2026.
  { code: 'anderson', name: 'Anderson Express', defaultUrl: 'https://anderson-ecommerce.ecotrack.dz' },
  { code: 'dhd', name: 'DHD Livraison', defaultUrl: null },
  { code: 'ba_consult', name: 'BA Consult', defaultUrl: null },
];

/**
 * Turns what the store owner pastes (`company.ecotrack.dz`,
 * `https://company.ecotrack.dz/`, `.../api/v1/...`) into the site origin.
 * Returns null when it is not a usable https address.
 */
export function normalizeEcotrackUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !url.hostname.includes('.') || url.username || url.password) return null;
  return url.origin;
}

/** API root used by the Ecotrack adapter for a saved address. */
export const ecotrackApiBase = (origin: string): string => `${origin}/api/v1`;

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
    // The ZR platform, not the old Procolis API (procolis.com), which no
    // longer creates parcels for ZR accounts. Written from the API docs; to be
    // checked with "Test connection" once the store has ZR API credentials.
    code: 'zr_express',
    name: 'ZR Express',
    platform: 'ZR_EXPRESS',
    baseUrl: 'https://api.zrexpress.app/api/v1',
    credentialFields: [
      {
        key: 'tenantId',
        label: 'Tenant ID',
        secret: false,
        required: true,
        help: 'ZR Express portal > API Rest (a UUID like xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx).',
      },
      {
        key: 'apiKey',
        label: 'API key',
        secret: true,
        required: true,
        help: 'ZR Express portal > API Rest > Token API > "Créer un nouveau token" (shown once).',
      },
      {
        key: 'webhookSecret',
        label: 'Webhook signing secret',
        secret: true,
        required: false,
        help: 'whsec_... secret of the webhook endpoint created in ZR for the URL below; used to verify each call.',
      },
    ],
    capabilities: FULL_CAPABILITIES,
    implemented: true,
  },
  // Coming soon: each runs its own API (NOEST and Zimou left Ecotrack), so
  // each needs its own adapter. Addresses and credential names are from
  // their public docs and must be checked with a real account first.
  {
    code: 'noest',
    name: 'NOEST Express',
    platform: 'NOEST',
    baseUrl: 'https://app.noest-dz.com/api/public',
    credentialFields: [
      { key: 'apiToken', label: 'API token', secret: true, required: true },
      { key: 'userGuid', label: 'User GUID', secret: false, required: true },
    ],
    capabilities: FULL_CAPABILITIES,
    implemented: false,
  },
  {
    code: 'zimou',
    name: 'Zimou Express',
    platform: 'ZIMOU',
    baseUrl: 'https://zimou.express/api',
    credentialFields: [{ key: 'apiToken', label: 'API token', secret: true, required: true }],
    capabilities: FULL_CAPABILITIES,
    implemented: false,
  },
  {
    code: 'maystro',
    name: 'Maystro Delivery',
    platform: 'MAYSTRO',
    baseUrl: 'https://backend.maystro-delivery.com/api',
    credentialFields: [{ key: 'apiToken', label: 'API token', secret: true, required: true }],
    capabilities: FULL_CAPABILITIES,
    implemented: false,
  },
  ...ECOTRACK_COMPANIES.map(
    ({ code, name, defaultUrl }): CarrierDefinition => ({
      code,
      name,
      platform: 'ECOTRACK',
      // Empty when the address must come from the account (`apiUrl`).
      baseUrl: defaultUrl ? ecotrackApiBase(defaultUrl) : '',
      credentialFields: ecotrackCredentials(defaultUrl),
      // No webhooks on Ecotrack: statuses are polled.
      capabilities: { ...FULL_CAPABILITIES, webhooks: false },
      // One adapter for all of them, checked live with Anderson.
      implemented: true,
    }),
  ),
];

/**
 * Cleans credentials before they are saved; throws a readable message when
 * a value cannot be used.
 */
export function normalizeCredentials(
  definition: CarrierDefinition,
  credentials: Record<string, string>,
): Record<string, string> {
  if (definition.platform !== 'ECOTRACK' || !credentials.apiUrl) return credentials;
  const origin = normalizeEcotrackUrl(credentials.apiUrl);
  if (!origin) {
    throw new Error(`"${credentials.apiUrl}" is not a valid https address (e.g. https://company.ecotrack.dz).`);
  }
  return { ...credentials, apiUrl: origin };
}

/** API root for an account: its own address first, then the catalog default. */
export function resolveBaseUrl(
  definition: CarrierDefinition,
  credentials: Record<string, string>,
  settingsBaseUrl: string | null | undefined,
): string {
  if (definition.platform === 'ECOTRACK' && credentials.apiUrl) {
    const origin = normalizeEcotrackUrl(credentials.apiUrl);
    if (origin) return ecotrackApiBase(origin);
  }
  return settingsBaseUrl?.trim() || definition.baseUrl;
}

const BY_CODE = new Map(CARRIER_CATALOG.map((carrier) => [carrier.code, carrier]));

export function findCarrier(code: string): CarrierDefinition | undefined {
  return BY_CODE.get(code);
}
