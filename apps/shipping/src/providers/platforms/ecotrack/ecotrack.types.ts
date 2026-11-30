/**
 * Ecotrack API v1 payloads (white-label platform behind Anderson and many
 * other companies), as observed on a live instance in Nov 2026 and in the
 * Postman docs. Numbers often arrive as strings.
 */

export interface EcotrackWilaya {
  wilaya_id: number;
  wilaya_name: string;
}

/** Communes have no id: orders reference them by `nom`. */
export interface EcotrackCommune {
  nom: string;
  wilaya_id: number;
  code_postal: string | null;
  has_stop_desk: number;
  is_active: number;
}

export interface EcotrackDesk {
  name: string;
  phone?: string | null;
  code_wilaya: string | number;
  wilaya: string | null;
  commune: string | null;
  adresse: string | null;
  map?: string | null;
}

export interface EcotrackDesks {
  my_desk?: unknown;
  other_desks: EcotrackDesk[];
}

export interface EcotrackWilayaFee {
  wilaya_id: number | string;
  tarif: number | string | null;
  tarif_stopdesk: number | string | null;
}

export interface EcotrackWeightRule {
  surfacturation_a_domicile_DA: number | string;
  surfacturation_stopdesk_DA: number | string;
  pour_chaque_KG: number | string;
  a_partir_de_KG: number | string;
}

export interface EcotrackFees {
  livraison: EcotrackWilayaFee[];
  poids?: { livraison?: EcotrackWeightRule };
}

export interface EcotrackCreateResult {
  success: boolean;
  tracking?: string;
  error?: number;
  message?: string;
  errors?: Record<string, string[]>;
}

export interface EcotrackTrackingInfo {
  recipientName?: string;
  activity?: Array<{
    date?: string;
    time?: string;
    status?: string;
    scanLocation?: string | null;
  }>;
}
