/** Storefront store information, managed from the dashboard. */

/** Social networks offered in the dashboard and rendered as icon buttons. */
export const SOCIAL_PLATFORMS = [
    'tiktok',
    'youtube',
    'instagram',
    'x',
    'facebook',
    'linkedin',
    'ouedkniss',
] as const;

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

/**
 * What the storefront navbar shows: the store logo, its name, both, or a
 * separate image (e.g. a wide logo that already contains the name).
 */
export const HEADER_BRANDS = ['both', 'logo', 'name', 'image'] as const;

export type HeaderBrand = (typeof HEADER_BRANDS)[number];

export interface PublicStorePhone {
    id: string;
    /** Display/filter value, kept exactly as entered. */
    number: string;
    /** Order in which phone numbers appear. */
    position: number;
}

export interface PublicStoreSocialLink {
    id: string;
    platform: SocialPlatform;
    url: string;
}

export interface PublicStoreInfo<TDate = string> {
    name: string;
    description: string;
    /** Absolute URL or API-relative upload path; empty when no logo is set. */
    logo: string;
    headerBrand: HeaderBrand;
    /** Navbar image used when `headerBrand` is `image`; empty when not set. */
    headerLogo: string;
    email: string;
    website: string;
    /** Human-readable address shown next to the map. */
    address: string;
    /** Raw value entered in the dashboard: link, coordinates or place name. */
    mapQuery: string;
    /** Google Maps link that opens the location in a new tab. */
    mapLink: string;
    /** URL ready for a Google Maps iframe; empty when no location is set. */
    mapEmbedUrl: string;
    /** Whether the optional YouTube section appears on the home page. */
    homeVideoEnabled: boolean;
    /** Raw YouTube link entered in the dashboard. */
    homeVideoUrl: string;
    /** URL ready for a YouTube iframe; empty when no valid link is set. */
    homeVideoEmbedUrl: string;
    phones: PublicStorePhone[];
    socialLinks: PublicStoreSocialLink[];
    createdAt: TDate;
    updatedAt: TDate;
}

/** Whole-store update. Phones/social links are replaced with the given lists. */
export interface StoreInfoPayload {
    name: string;
    description: string;
    logo: string;
    /** Omitting a navbar field keeps its saved value. */
    headerBrand?: HeaderBrand;
    headerLogo?: string;
    email: string;
    website: string;
    address: string;
    mapQuery: string;
    /** Optional home-page video. Omitting either field disables the section. */
    homeVideoEnabled?: boolean;
    homeVideoUrl?: string;
    phones: string[];
    socialLinks: Array<{ platform: SocialPlatform; url: string }>;
}
