/**
 * Yalidine API v1 payloads, as observed on the live API (Nov 2026) and the
 * integration docs. Numbers sometimes arrive as strings, so parse defensively.
 */

export interface YalidinePage<T> {
  has_more: boolean;
  total_data: number;
  data: T[];
  links?: { self?: string; next?: string };
}

export interface YalidineWilaya {
  id: number;
  name: string;
  zone: number;
  is_deliverable: number;
}

export interface YalidineCommune {
  id: number;
  name: string;
  wilaya_id: number;
  wilaya_name: string;
  has_stop_desk: number;
  is_deliverable: number;
  delivery_time_parcel: number | null;
  delivery_time_payment: number | null;
}

export interface YalidineCenter {
  center_id: number;
  name: string;
  address: string | null;
  gps: string | null;
  commune_id: number;
  commune_name: string;
  wilaya_id: number;
  wilaya_name: string;
}

export interface YalidineCommuneFee {
  commune_id: number;
  commune_name: string;
  express_home: number | string | null;
  express_desk: number | string | null;
  economic_home: number | string | null;
  economic_desk: number | string | null;
}

export interface YalidineFees {
  from_wilaya_name: string;
  to_wilaya_name: string;
  zone: number;
  retour_fee: number | string;
  cod_percentage: number | string;
  insurance_percentage: number | string;
  /** DA per kg above 5 kg (billable weight). */
  oversize_fee: number | string;
  per_commune: Record<string, YalidineCommuneFee>;
}

export interface YalidineParcelInput {
  order_id: string;
  from_wilaya_name: string;
  firstname: string;
  familyname: string;
  contact_phone: string;
  address: string;
  to_commune_name: string;
  to_wilaya_name: string;
  product_list: string;
  price: number;
  do_insurance: boolean;
  declared_value: number;
  length: number;
  width: number;
  height: number;
  weight: number;
  freeshipping: boolean;
  is_stopdesk: boolean;
  stopdesk_id?: number | null;
  has_exchange: boolean;
  product_to_collect?: string | null;
}

export interface YalidineParcelResult {
  success: boolean;
  order_id: string;
  tracking: string | null;
  import_id?: number | null;
  label?: string | null;
  labels?: string | null;
  message?: string | null;
}

export interface YalidineParcel {
  tracking: string;
  order_id: string;
  /** not-ready | ready | receivable | payed */
  payment_status?: string | null;
  last_status: string;
  date_last_status: string | null;
  delivery_fee: number | string | null;
  label: string | null;
}

export interface YalidineHistory {
  date_status: string;
  tracking: string;
  status: string;
  reason: string | null;
  center_name: string | null;
  wilaya_name: string | null;
  commune_name: string | null;
}

export interface YalidineWebhookEvent {
  event_id: string;
  occurred_at: string;
  data: {
    tracking?: string;
    status?: string;
    reason?: string | null;
    [key: string]: unknown;
  };
}

export interface YalidineWebhookPayload {
  type: string;
  events: YalidineWebhookEvent[];
}
