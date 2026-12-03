/**
 * Shapes of the ZR Express platform API (https://api.zrexpress.app, docs at
 * https://docs.zrexpress.app). Only the fields the adapter reads are listed.
 */

export interface ZrPage<T> {
  items?: T[];
  pageNumber?: number;
  totalPages?: number;
  hasNext?: boolean;
}

export interface ZrTerritory {
  id: string;
  code?: number | null;
  name?: string | null;
  postalCode?: string | null;
  /** `wilaya` or `commune`. */
  level?: string | null;
  parentId?: string | null;
  delivery?: { hasHomeDelivery?: boolean; hasPickupPoint?: boolean } | null;
}

export interface ZrAddress {
  street?: string | null;
  city?: string | null;
  cityTerritoryId?: string | null;
  district?: string | null;
  districtTerritoryId?: string | null;
}

export interface ZrHub {
  id: string;
  name?: string | null;
  /** e.g. `stopdesk`, `sorting-center-hub`. */
  type?: string | null;
  isPickupPoint?: boolean | null;
  address?: ZrAddress | null;
  openingHours?: string | null;
}

export interface ZrRate {
  toTerritoryId: string;
  toTerritoryCode?: number | null;
  toTerritoryName?: string | null;
  toTerritoryLevel?: string | null;
  /** `deliveryType` is `home` or `pickup-point`. */
  deliveryPrices?: Array<{ deliveryType?: string | null; price?: number | null }> | null;
}

export interface ZrState {
  id?: string;
  name?: string | null;
  description?: string | null;
}

export interface ZrSituation {
  name?: string | null;
  slug?: string | null;
  description?: string | null;
}

export interface ZrParcel {
  id: string;
  trackingNumber?: string | null;
  amount?: number | null;
  deliveryPrice?: number | null;
  deliveryType?: string | null;
  externalId?: string | null;
  state?: ZrState | null;
  situation?: ZrSituation | null;
  lastStateUpdateAt?: string | null;
}

export interface ZrStateHistoryEntry {
  id?: string;
  createdAt?: string | null;
  newState?: ZrState | null;
  location?: { hubName?: string | null; hubCity?: string | null } | null;
  comment?: string | null;
  situations?: Array<{ situationName?: string | null; situationSlug?: string | null; createdAt?: string | null }> | null;
}

export interface ZrWorkflow {
  id?: string;
  isDefault?: boolean | null;
  states?: Array<{ id: string; name?: string | null }> | null;
}

export interface ZrBulkResult {
  successCount?: number;
  failureCount?: number;
  failures?: Array<{ trackingNumber?: string | null; errorCode?: string | null; errorMessage?: string | null }> | null;
}

export interface ZrLabels {
  parcelLabelFiles?: Array<{ trackingNumber?: string | null; fileUrl?: string | null }> | null;
  failedTrackingNumbers?: string[] | null;
}

/** RFC 7807 error body returned on 4xx. */
export interface ZrProblem {
  title?: string | null;
  detail?: string | null;
  errors?: Array<{ code?: string | null; description?: string | null }> | null;
}

export interface ZrWebhookEnvelope {
  eventType?: string;
  occurredAt?: string;
  data?: ZrParcel & { isReturn?: boolean | null };
}
