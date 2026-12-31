/**
 * Landing pages: a vertical run of full-width images that ends with the
 * product or offer page they promote, served at `storeURL/<slug>`.
 */
export const LANDING_TARGET_TYPES = ['PRODUCT', 'OFFER'] as const;
export type LandingTargetType = (typeof LANDING_TARGET_TYPES)[number];

/** Lowercase letters, digits and inner hyphens, e.g. `buytshirt` or `summer-sale`. */
export const LANDING_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
export const LANDING_SLUG_MAX_LENGTH = 80;
export const MAX_LANDING_IMAGES = 30;

/**
 * First path segments already used by the storefront, or by the API served
 * behind the same domain. A landing page cannot take any of them. (Files such as
 * `favicon.ico` cannot clash: slugs never contain a dot.)
 */
export const RESERVED_LANDING_SLUGS: readonly string[] = [
    'api',
    'v1',
    'uploads',
    'admin',
    'products',
    'offers',
    'checkout',
    'order-confirmation',
    'faq',
    'policy',
    'login',
    'profile',
];

export function isReservedLandingSlug(slug: string): boolean {
    return RESERVED_LANDING_SLUGS.includes(slug);
}

export interface PublicLandingPage<TDate = string> {
    id: string;
    slug: string;
    /** Browser tab and link-preview title. */
    title: string;
    targetType: LandingTargetType;
    /** Set when `targetType` is `PRODUCT`; `null` once that product is deleted. */
    productId: string | null;
    /** Set when `targetType` is `OFFER`; `null` once that offer is deleted. */
    offerId: string | null;
    /** Absolute URLs or API-relative upload paths, in display order. */
    images: string[];
    isActive: boolean;
    createdAt: TDate;
    updatedAt: TDate;
}

/** One published landing page, as listed for the storefront sitemap. */
export type PublicLandingLink<TDate = string> = Pick<PublicLandingPage<TDate>, 'slug' | 'updatedAt'>;

export interface LandingPagePayload {
    slug: string;
    title: string;
    targetType: LandingTargetType;
    productId?: string | null;
    offerId?: string | null;
    images: string[];
    isActive: boolean;
}
