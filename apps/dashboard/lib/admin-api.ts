import {
  AdminRole,
  type AdminLoginPayload,
  type AdminLoginResponse,
  type ApiErrorResponse,
  type AdminOrder,
  type AdminTrackingEventList,
  type StatisticsQuery,
  type AdAccountPayload,
  type AdAccountSummary,
  type AdCampaignPayload,
  type AdCampaignSummary,
  type AdImportPayload,
  type AdImportResult,
  type AdSpendEntry,
  type AdSpendListQuery,
  type AdSpendPayload,
  type AdTopUpPayload,
  type AdTopUpSummary,
  type StatisticsReport,
  type AdminTrackingEventQuery,
  type AdminTrackingPixel,
  type TrackingEventName,
  type TrackingPixelPayload,
  type TrackingTestResult,
  type AdminOrderList,
  type AdminOrderListQuery,
  type CarrierAccountPayload,
  type OrderEditPayload,
  type CarrierLocationSummary,
  type CarrierSummary,
  type CategoryPayload,
  type LocationSyncReport,
  type ShippingGeoReference,
  type ShippingQuoteRequest,
  type ShippingQuoteResponse,
  type ChangeAdminPasswordPayload,
  type CreateAdminCommentPayload,
  type CreateAdminPayload,
  type FaqPayload,
  type FamilyPayload,
  type GalleryPhotoPayload,
  type GalleryState,
  type LandingPagePayload,
  type PublicLandingPage,
  type GalleryStatusPayload,
  type MessageResponse,
  type OfferPayload,
  type OrderPayload,
  type PolicyArticlePayload,
  type ProductPayload,
  type PublicAdmin,
  type PublicCategory,
  type PublicComment,
  type PublicFaqItem,
  type PublicFamily,
  type PublicGalleryPhoto,
  type PublicOffer,
  type PublicPolicyArticle,
  type PublicOrder,
  type PublicProduct,
  type PublicStoreInfo,
  type PublicStockAvailability,
  type PublicStockEntry,
  type PublicSupplier,
  type PublicUser,
  type StockEntryFilter,
  type StockEntryPayload,
  type StoreInfoPayload,
  type SupplierPayload,
  type UploadImageKind,
  type UploadImageResponse,
} from '@repo/types';

/** Future dashboard screens should use these exact role values, not local copies. */
export { AdminRole };

/** Catalog contracts used by the dashboard editors. */
export type {
  AdminOrder,
  AdminOrderList,
  AdminOrderListQuery,
  OrderEditPayload,
  CarrierAccountPayload,
  CarrierLocationSummary,
  CarrierSummary,
  LocationSyncReport,
  ShippingGeoReference,
  ShippingQuoteRequest,
  ShippingQuoteResponse,
  CategoryPayload,
  CreateAdminCommentPayload,
  FaqPayload,
  PublicFaqItem,
  PublicComment,
  GalleryPhotoPayload,
  GalleryState,
  LandingPagePayload,
  PublicLandingPage,
  GalleryStatusPayload,
  PublicGalleryPhoto,
  FamilyPayload,
  OfferPayload,
  OrderPayload,
  ProductImagePayload,
  ProductPayload,
  ProductVariantPayload,
  PublicCategory,
  PublicFamily,
  PublicOffer,
  PublicOrder,
  PolicyArticlePayload,
  PublicPolicyArticle,
  PublicProduct,
  PublicProductImage,
  PublicProductSku,
  PublicProductVariant,
  PublicStoreInfo,
  PublicStockAvailability,
  PublicStockEntry,
  PublicSupplier,
  StockEntryFilter,
  StockEntryPayload,
  StoreInfoPayload,
  SupplierPayload,
  UploadImageKind,
  UploadImageResponse,
} from '@repo/types';

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3002').replace(/\/+$/, '');

/**
 * Uploaded images are served by the API at `/uploads/<file>`, not by the
 * dashboard. Resolve relative media URLs against the API origin so thumbnails
 * work when both apps run on different hosts/ports and stay same-origin safe
 * when `NEXT_PUBLIC_API_URL` is empty in production.
 */
export function resolveMediaUrl(url: string): string {
  if (url.startsWith('//') || /^https?:\/\//i.test(url) || url.startsWith('data:')) {
    return url;
  }
  return `${API_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

export class AdminApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
  }
}

interface AdminFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Send the body as multipart/form-data; no JSON content-type is added. */
  formData?: boolean;
}

/** Sends the `admin_session` cookie and reads the shared error/response shapes. */
async function adminFetch<T>(path: string, options: AdminFetchOptions = {}): Promise<T> {
  const { body, method = 'GET' } = options;
  const useFormData =
    options.formData ?? (typeof FormData !== 'undefined' && body instanceof FormData);
  const hasBody = body !== undefined;

  const response = await fetch(`${API_URL}${path}`, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers:
      hasBody && !useFormData ? { 'content-type': 'application/json' } : undefined,
    body: hasBody ? (useFormData ? (body as FormData) : JSON.stringify(body)) : undefined,
  });

  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    try {
      const error = (await response.json()) as Partial<ApiErrorResponse>;
      if (typeof error.message === 'string') message = error.message;
    } catch {
      // Non-JSON error page (proxy, crash, ...): keep the HTTP status message.
    }
    throw new AdminApiError(response.status, message);
  }

  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

/** Absolute URL of an API path, e.g. to open a carrier label in a new tab. */
export function apiUrl(path: string): string {
  return `${API_URL}${path}`;
}

const orderPath = (id: string, action = '') =>
  `/v1/admin/orders/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

export const adminApi = {
  // Ad spend: managers and the system admin.
  listAdAccounts: () => adminFetch<AdAccountSummary[]>('/v1/admin/ads/accounts'),
  createAdAccount: (payload: AdAccountPayload) =>
    adminFetch<AdAccountSummary>('/v1/admin/ads/accounts', { method: 'POST', body: payload }),
  updateAdAccount: (id: string, payload: AdAccountPayload) =>
    adminFetch<AdAccountSummary>(`/v1/admin/ads/accounts/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  removeAdAccount: (id: string) =>
    adminFetch<void>(`/v1/admin/ads/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listAdTopUps: () => adminFetch<AdTopUpSummary[]>('/v1/admin/ads/topups'),
  addAdTopUp: (payload: AdTopUpPayload) =>
    adminFetch<AdTopUpSummary>('/v1/admin/ads/topups', { method: 'POST', body: payload }),
  removeAdTopUp: (id: string) =>
    adminFetch<void>(`/v1/admin/ads/topups/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listAdCampaigns: () => adminFetch<AdCampaignSummary[]>('/v1/admin/ads/campaigns'),
  createAdCampaign: (payload: AdCampaignPayload) =>
    adminFetch<AdCampaignSummary>('/v1/admin/ads/campaigns', { method: 'POST', body: payload }),
  updateAdCampaign: (id: string, payload: AdCampaignPayload) =>
    adminFetch<AdCampaignSummary>(`/v1/admin/ads/campaigns/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  removeAdCampaign: (id: string) =>
    adminFetch<void>(`/v1/admin/ads/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listAdSpend: (query: AdSpendListQuery) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value) params.set(key, String(value));
    return adminFetch<AdSpendEntry[]>(`/v1/admin/ads/spend?${params.toString()}`);
  },
  setAdSpend: (payload: AdSpendPayload) =>
    adminFetch<{ days: number }>('/v1/admin/ads/spend', { method: 'POST', body: payload }),
  removeAdSpend: (id: string) =>
    adminFetch<void>(`/v1/admin/ads/spend/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  importAdSpend: (payload: AdImportPayload) =>
    adminFetch<AdImportResult>('/v1/admin/ads/import', { method: 'POST', body: payload }),

  // Statistics: managers and the system admin.
  statistics: (query: StatisticsQuery) =>
    adminFetch<StatisticsReport>(
      `/v1/admin/statistics?${new URLSearchParams({
        from: query.from,
        to: query.to,
        ...(query.productId ? { productId: query.productId } : {}),
      }).toString()}`,
    ),

  // Orders: every admin role (confirmation agents included) can follow and update them.
  listOrders: (query: AdminOrderListQuery = {}) => {
    const params = new URLSearchParams(
      Object.entries(query)
        .filter(([, value]) => value !== undefined && value !== null && value !== '')
        .map(([key, value]) => [key, String(value)]),
    ).toString();
    return adminFetch<AdminOrderList>(`/v1/admin/orders${params ? `?${params}` : ''}`);
  },
  getOrder: (id: string) => adminFetch<AdminOrder>(orderPath(id)),
  editOrder: (id: string, payload: OrderEditPayload) =>
    adminFetch<AdminOrder>(orderPath(id), { method: 'PATCH', body: payload }),
  confirmOrder: (id: string) => adminFetch<AdminOrder>(orderPath(id, 'confirm'), { method: 'POST' }),
  orderNoAnswer: (id: string, note?: string) =>
    adminFetch<AdminOrder>(orderPath(id, 'no-answer'), { method: 'POST', body: { note: note || null } }),
  postponeOrder: (id: string, postponedUntil: string, note?: string) =>
    adminFetch<AdminOrder>(orderPath(id, 'postpone'), {
      method: 'POST',
      body: { postponedUntil, note: note || null },
    }),
  cancelOrder: (id: string, reason: string) =>
    adminFetch<AdminOrder>(orderPath(id, 'cancel'), { method: 'POST', body: { reason } }),
  returnOrder: (id: string, note?: string) =>
    adminFetch<AdminOrder>(orderPath(id, 'return'), { method: 'POST', body: { note: note || null } }),
  deliverOrder: (id: string, note?: string) =>
    adminFetch<AdminOrder>(orderPath(id, 'deliver'), { method: 'POST', body: { note: note || null } }),
  addOrderNote: (id: string, note: string) =>
    adminFetch<AdminOrder>(orderPath(id, 'notes'), { method: 'POST', body: { note } }),
  shipOrder: (id: string) => adminFetch<AdminOrder>(orderPath(id, 'ship'), { method: 'POST' }),
  refreshOrder: (id: string) => adminFetch<AdminOrder>(orderPath(id, 'refresh'), { method: 'POST' }),
  orderLabelUrl: (id: string) => apiUrl(orderPath(id, 'label')),

  // Shipping companies (all active admins may read; system/manager may change).
  listTrackingPixels: () => adminFetch<AdminTrackingPixel[]>('/v1/admin/tracking/pixels'),
  createTrackingPixel: (payload: TrackingPixelPayload) =>
    adminFetch<AdminTrackingPixel>('/v1/admin/tracking/pixels', { method: 'POST', body: payload }),
  updateTrackingPixel: (id: string, payload: TrackingPixelPayload) =>
    adminFetch<AdminTrackingPixel>(`/v1/admin/tracking/pixels/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  removeTrackingPixel: (id: string) =>
    adminFetch<void>(`/v1/admin/tracking/pixels/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  testTrackingPixel: (id: string, eventName: TrackingEventName) =>
    adminFetch<TrackingTestResult>(`/v1/admin/tracking/pixels/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      body: { eventName },
    }),
  listTrackingEvents: (query: AdminTrackingEventQuery) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value));
    const serialized = params.toString();
    return adminFetch<AdminTrackingEventList>(`/v1/admin/tracking/events${serialized ? `?${serialized}` : ''}`);
  },
  retryTrackingEvents: (payload: { ids?: string[]; pixelId?: string }) =>
    adminFetch<{ requeued: number }>('/v1/admin/tracking/events/retry', { method: 'POST', body: payload }),
  shippingGeography: () => adminFetch<ShippingGeoReference>('/v1/admin/shipping/geography'),
  listCarriers: () => adminFetch<CarrierSummary[]>('/v1/admin/shipping/carriers'),
  saveCarrier: (code: string, payload: CarrierAccountPayload) =>
    adminFetch<CarrierSummary>(`/v1/admin/shipping/carriers/${encodeURIComponent(code)}`, {
      method: 'PUT',
      body: payload,
    }),
  removeCarrier: (code: string) =>
    adminFetch<void>(`/v1/admin/shipping/carriers/${encodeURIComponent(code)}`, { method: 'DELETE' }),
  testCarrier: (code: string) =>
    adminFetch<CarrierSummary>(`/v1/admin/shipping/carriers/${encodeURIComponent(code)}/test`, {
      method: 'POST',
    }),
  syncCarrierLocations: (code: string) =>
    adminFetch<LocationSyncReport>(
      `/v1/admin/shipping/carriers/${encodeURIComponent(code)}/locations/sync`,
      { method: 'POST' },
    ),
  listCarrierLocations: (code: string, filter: { kind?: string; matchStatus?: string } = {}) => {
    const query = new URLSearchParams(
      Object.entries(filter).filter((entry): entry is [string, string] => !!entry[1]),
    ).toString();
    return adminFetch<CarrierLocationSummary[]>(
      `/v1/admin/shipping/carriers/${encodeURIComponent(code)}/locations${query ? `?${query}` : ''}`,
    );
  },
  setLocationMatch: (id: string, communeCode: string | null) =>
    adminFetch<CarrierLocationSummary>(`/v1/admin/shipping/locations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { communeCode },
    }),
  shippingQuote: (payload: ShippingQuoteRequest) =>
    adminFetch<ShippingQuoteResponse>('/v1/admin/shipping/quotes', { method: 'POST', body: payload }),

  login: (payload: AdminLoginPayload) =>
    adminFetch<AdminLoginResponse>('/v1/admin/auth/login', { method: 'POST', body: payload }),
  me: () => adminFetch<PublicAdmin>('/v1/admin/auth/me'),
  list: () => adminFetch<PublicAdmin[]>('/v1/admin/admins'),
  /** Any active admin may read the storefront's public customer records. */
  listUsers: () => adminFetch<PublicUser[]>('/v1/users'),
  create: (payload: CreateAdminPayload) =>
    adminFetch<PublicAdmin>('/v1/admin/admins', { method: 'POST', body: payload }),
  remove: (id: string) =>
    adminFetch<void>(`/v1/admin/admins/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  changePassword: (payload: ChangeAdminPasswordPayload) =>
    adminFetch<MessageResponse>('/v1/admin/auth/change-password', {
      method: 'POST',
      body: payload,
    }),
  logout: () => adminFetch<void>('/v1/admin/auth/logout', { method: 'POST' }),

  // Categories (all active admins may read; system/manager may mutate).
  listCategories: () => adminFetch<PublicCategory[]>('/v1/admin/categories'),
  getCategory: (id: string) =>
    adminFetch<PublicCategory>(`/v1/admin/categories/${encodeURIComponent(id)}`),
  createCategory: (payload: CategoryPayload) =>
    adminFetch<PublicCategory>('/v1/admin/categories', { method: 'POST', body: payload }),
  updateCategory: (id: string, payload: CategoryPayload) =>
    adminFetch<PublicCategory>(`/v1/admin/categories/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  removeCategory: (id: string) =>
    adminFetch<void>(`/v1/admin/categories/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Products (all active admins may read; system/manager may mutate).
  listProducts: () => adminFetch<PublicProduct[]>('/v1/admin/products'),
  getProduct: (id: string) =>
    adminFetch<PublicProduct>(`/v1/admin/products/${encodeURIComponent(id)}`),
  createProduct: (payload: ProductPayload) =>
    adminFetch<PublicProduct>('/v1/admin/products', { method: 'POST', body: payload }),
  updateProduct: (id: string, payload: ProductPayload) =>
    adminFetch<PublicProduct>(`/v1/admin/products/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  removeProduct: (id: string) =>
    adminFetch<void>(`/v1/admin/products/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Families (separate from categories; system/manager may mutate).
  listFamilies: () => adminFetch<PublicFamily[]>('/v1/admin/families'),
  getFamily: (id: string) =>
    adminFetch<PublicFamily>(`/v1/admin/families/${encodeURIComponent(id)}`),
  createFamily: (payload: FamilyPayload) =>
    adminFetch<PublicFamily>('/v1/admin/families', { method: 'POST', body: payload }),
  updateFamily: (id: string, payload: FamilyPayload) =>
    adminFetch<PublicFamily>(`/v1/admin/families/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  removeFamily: (id: string) =>
    adminFetch<void>(`/v1/admin/families/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Offers (single-product and pack promotions; system/manager may mutate).
  listOffers: () => adminFetch<PublicOffer[]>('/v1/admin/offers'),
  getOffer: (id: string) => adminFetch<PublicOffer>(`/v1/admin/offers/${encodeURIComponent(id)}`),
  createOffer: (payload: OfferPayload) =>
    adminFetch<PublicOffer>('/v1/admin/offers', { method: 'POST', body: payload }),
  updateOffer: (id: string, payload: OfferPayload) =>
    adminFetch<PublicOffer>(`/v1/admin/offers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  removeOffer: (id: string) =>
    adminFetch<void>(`/v1/admin/offers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Testimonials (all active admins may read; system/manager may create/delete).
  listComments: () => adminFetch<PublicComment[]>('/v1/admin/comments'),
  createComment: (payload: CreateAdminCommentPayload) =>
    adminFetch<PublicComment>('/v1/admin/comments', { method: 'POST', body: payload }),
  approveComment: (id: string) =>
    adminFetch<PublicComment>(`/v1/admin/comments/${id}/approve`, { method: 'POST' }),
  removeComment: (id: string) =>
    adminFetch<void>(`/v1/admin/comments/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Gallery (all active admins may read; system/manager may mutate).
  getGallery: () => adminFetch<GalleryState>('/v1/admin/gallery'),
  setGalleryStatus: (payload: GalleryStatusPayload) =>
    adminFetch<GalleryState>('/v1/admin/gallery/status', { method: 'PUT', body: payload }),
  createGalleryPhoto: (payload: GalleryPhotoPayload) =>
    adminFetch<PublicGalleryPhoto>('/v1/admin/gallery/photos', {
      method: 'POST',
      body: payload,
    }),
  removeGalleryPhoto: (id: string) =>
    adminFetch<void>(`/v1/admin/gallery/photos/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Landing pages (system/manager only).
  listLandingPages: () => adminFetch<PublicLandingPage[]>('/v1/admin/landing-pages'),
  createLandingPage: (payload: LandingPagePayload) =>
    adminFetch<PublicLandingPage>('/v1/admin/landing-pages', { method: 'POST', body: payload }),
  updateLandingPage: (id: string, payload: LandingPagePayload) =>
    adminFetch<PublicLandingPage>(`/v1/admin/landing-pages/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  removeLandingPage: (id: string) =>
    adminFetch<void>(`/v1/admin/landing-pages/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Storefront FAQ (all active admins may read; system/manager may mutate).
  listFaqs: () => adminFetch<PublicFaqItem[]>('/v1/admin/faq'),
  getFaq: (id: string) =>
    adminFetch<PublicFaqItem>(`/v1/admin/faq/${encodeURIComponent(id)}`),
  createFaq: (payload: FaqPayload) =>
    adminFetch<PublicFaqItem>('/v1/admin/faq', { method: 'POST', body: payload }),
  updateFaq: (id: string, payload: FaqPayload) =>
    adminFetch<PublicFaqItem>(`/v1/admin/faq/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  removeFaq: (id: string) =>
    adminFetch<void>(`/v1/admin/faq/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Storefront policy articles (all active admins may read; system/manager may mutate).
  listPolicies: () => adminFetch<PublicPolicyArticle[]>('/v1/admin/policy'),
  getPolicy: (id: string) =>
    adminFetch<PublicPolicyArticle>(`/v1/admin/policy/${encodeURIComponent(id)}`),
  createPolicy: (payload: PolicyArticlePayload) =>
    adminFetch<PublicPolicyArticle>('/v1/admin/policy', { method: 'POST', body: payload }),
  updatePolicy: (id: string, payload: PolicyArticlePayload) =>
    adminFetch<PublicPolicyArticle>(`/v1/admin/policy/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  removePolicy: (id: string) =>
    adminFetch<void>(`/v1/admin/policy/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Store page (all active admins may read; system/manager may edit).
  getStore: () => adminFetch<PublicStoreInfo>('/v1/admin/store'),
  updateStore: (payload: StoreInfoPayload) =>
    adminFetch<PublicStoreInfo>('/v1/admin/store', { method: 'PUT', body: payload }),

  // Suppliers (all active admins may read; system/manager may mutate).
  listSuppliers: () => adminFetch<PublicSupplier[]>('/v1/admin/suppliers'),
  createSupplier: (payload: SupplierPayload) =>
    adminFetch<PublicSupplier>('/v1/admin/suppliers', { method: 'POST', body: payload }),
  updateSupplier: (id: string, payload: SupplierPayload) =>
    adminFetch<PublicSupplier>(`/v1/admin/suppliers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  removeSupplier: (id: string) =>
    adminFetch<void>(`/v1/admin/suppliers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Stock entries (all active admins may read; system/manager may create; system may delete).
  listStockEntries: (filter: StockEntryFilter = {}) => {
    const params = new URLSearchParams();
    if (filter.month !== undefined) params.set('month', String(filter.month));
    if (filter.year !== undefined) params.set('year', String(filter.year));
    if (filter.productId) params.set('productId', filter.productId);
    if (filter.skuId) params.set('skuId', filter.skuId);
    if (filter.supplierId) params.set('supplierId', filter.supplierId);
    const query = params.toString();
    return adminFetch<PublicStockEntry[]>(
      `/v1/admin/stock-entries${query ? `?${query}` : ''}`,
    );
  },
  createStockEntry: (payload: StockEntryPayload) =>
    adminFetch<PublicStockEntry>('/v1/admin/stock-entries', { method: 'POST', body: payload }),
  removeStockEntry: (id: string) =>
    adminFetch<void>(`/v1/admin/stock-entries/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Live per-SKU stock snapshot used by stock and POS pickers. */
  listStockAvailability: () =>
    adminFetch<PublicStockAvailability[]>('/v1/admin/stock/availability'),

  // POS orders (readable by all active admins; system/manager may create).
  listPosOrders: () => adminFetch<PublicOrder[]>('/v1/admin/pos/orders'),
  getPosOrder: (id: string) =>
    adminFetch<PublicOrder>(`/v1/admin/pos/orders/${encodeURIComponent(id)}`),
  createPosOrder: (payload: OrderPayload) =>
    adminFetch<PublicOrder>('/v1/admin/pos/orders', { method: 'POST', body: payload }),

  uploadImage: (file: File, kind: UploadImageKind = 'product') => {
    const formData = new FormData();
    formData.append('file', file);
    return adminFetch<UploadImageResponse>(
      `/v1/admin/uploads?kind=${encodeURIComponent(kind)}`,
      {
        method: 'POST',
        body: formData,
        formData: true,
      },
    );
  },
};
