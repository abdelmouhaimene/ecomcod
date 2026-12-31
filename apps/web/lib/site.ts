/** Public address of the storefront; set by docker-compose from STORE_DOMAIN. */
export const SITE_URL: URL = (() => {
  try {
    return new URL(process.env.SITE_URL || 'http://localhost:3000');
  } catch {
    return new URL('http://localhost:3000');
  }
})();

/** Absolute URL, as sitemaps and structured data require. Server only. */
export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).href;
}
