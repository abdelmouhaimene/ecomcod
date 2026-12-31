import { MAX_PRODUCT_PAGE_SIZE } from '@repo/types';
import type {
  ApiErrorResponse,
  CreateCommentPayload,
  GalleryState,
  PublicLandingLink,
  PublicLandingPage,
  OrderPayload,
  PublicFaqItem,
  PublicPolicyArticle,
  PaginatedProducts,
  ProductListQuery,
  PublicComment,
  PublicCategory,
  PublicFamily,
  PublicOffer,
  PublicOrder,
  PublicProduct,
  PublicStoreInfo,
  ShippingQuoteResponse,
} from '@repo/types';

/**
 * The browser talks to the Nest API directly. Cookies (including the httpOnly
 * session cookie) are only sent when `credentials: 'include'` is set, which is
 * why every request goes through this helper instead of a bare `fetch`.
 */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3002').replace(
  /\/+$/,
  ''
);

/**
 * Server-side calls (metadata, structured data) cannot use a relative URL:
 * in production the browser reaches the API on the same origin, while the
 * server reaches it on the internal network (`API_INTERNAL_URL`).
 */
const SERVER_API_URL = (process.env.API_INTERNAL_URL || API_URL || 'http://localhost:3002').replace(
  /\/+$/,
  ''
);

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body' | 'credentials'> {
  /** Plain JSON body; serialized here so callers never forget the headers. */
  body?: unknown;
}

/** Reads the shared `ApiErrorResponse.message` (or Nest's string[]) safely. */
function messageFromBody(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;

  const message: unknown = (body as Partial<ApiErrorResponse>).message;
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) {
    const parts = message.filter((part): part is string => typeof part === 'string');
    if (parts.length > 0) return parts.join(' ');
  }
  return null;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { body, headers, ...init } = options;
  const requestHeaders = new Headers(headers);
  if (body !== undefined && !requestHeaders.has('content-type')) {
    requestHeaders.set('content-type', 'application/json');
  }

  // Network failures reject with a TypeError, which callers treat as "API down".
  const onServer = typeof window === 'undefined';
  const response = await fetch(`${onServer ? SERVER_API_URL : API_URL}${path}`, {
    credentials: 'include',
    // Server (page metadata, structured data): public data reused for a
    // minute. Browser: the API's Cache-Control decides; only public catalog
    // answers carry one, everything personal is revalidated every time.
    ...(onServer && !init.cache && !init.next ? { next: { revalidate: 60 } } : {}),
    ...init,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    try {
      message = messageFromBody(await response.json()) ?? message;
    } catch {
      // Non-JSON error page (proxy, crash, ...): keep the HTTP status message.
    }
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Builds the URL query string that is the source of truth for the catalog. */
function productQuery(query: ProductListQuery = {}): string {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  if (query.q) params.set('q', query.q);
  if (query.categoryId) params.set('categoryId', query.categoryId);
  if (query.familyId) params.set('familyId', query.familyId);
  if (query.ids?.length) params.set('ids', query.ids.join(','));
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

/** Typed storefront calls. All paths are relative to `API_URL`. */
export const catalogApi = {
  listProducts: (query: ProductListQuery = {}) =>
    apiFetch<PaginatedProducts>(`/v1/products${productQuery(query)}`),
  /** Only the given products (offers, bag...), never the whole catalog. */
  getProductsByIds: async (ids: readonly string[]): Promise<PublicProduct[]> => {
    const unique = [...new Set(ids)].filter(Boolean);
    const chunks: string[][] = [];
    for (let start = 0; start < unique.length; start += MAX_PRODUCT_PAGE_SIZE) {
      chunks.push(unique.slice(start, start + MAX_PRODUCT_PAGE_SIZE));
    }
    const pages = await Promise.all(
      chunks.map((chunk) => catalogApi.listProducts({ ids: chunk, limit: chunk.length })),
    );
    return pages.flatMap((page) => page.items);
  },
  listCategories: () => apiFetch<PublicCategory[]>('/v1/categories'),
  getProduct: (id: string) =>
    apiFetch<PublicProduct>(`/v1/products/${encodeURIComponent(id)}`),
  listActiveOffers: (options?: Pick<ApiFetchOptions, 'cache'>) =>
    apiFetch<PublicOffer[]>('/v1/offers/active', options),
  getOffer: (id: string) =>
    apiFetch<PublicOffer>(`/v1/offers/${encodeURIComponent(id)}`),
  listComments: () => apiFetch<PublicComment[]>('/v1/comments'),
  listActiveFaqs: () => apiFetch<PublicFaqItem[]>('/v1/faq'),
  listActivePolicies: () => apiFetch<PublicPolicyArticle[]>('/v1/policy'),
  getGallery: () => apiFetch<GalleryState>('/v1/gallery'),
  getStore: (options?: Pick<ApiFetchOptions, 'cache'>) =>
    apiFetch<PublicStoreInfo>('/v1/store', options),
  /** Published landing page at `storeURL/<slug>`; 404 when unknown or hidden. */
  getLandingPage: (slug: string) =>
    apiFetch<PublicLandingPage>(`/v1/landing-pages/${encodeURIComponent(slug)}`),
  /** Every published landing page address, for the sitemap. */
  listLandingPages: () => apiFetch<PublicLandingLink[]>('/v1/landing-pages'),
  createComment: (payload: CreateCommentPayload) =>
    apiFetch<PublicComment>('/v1/comments', { method: 'POST', body: payload }),
  listFamilies: () => apiFetch<PublicFamily[]>('/v1/families'),
  createOrder: (payload: OrderPayload) =>
    apiFetch<PublicOrder>('/v1/orders', { method: 'POST', body: payload }),
  getOrder: (id: string) =>
    apiFetch<PublicOrder>(`/v1/orders/${encodeURIComponent(id)}`),
  /** Delivery options of every enabled carrier for a commune. */
  /** `items` (every unit in the bag) lets carriers add weight fees. */
  getShippingQuotes: (
    wilayaCode: string,
    communeCode: string,
    items: Array<{ skuId: string; quantity: number }> = [],
  ) =>
    apiFetch<ShippingQuoteResponse>('/v1/shipping/quotes', {
      method: 'POST',
      body: { wilayaCode, communeCode, items },
    }),
};
