import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { absoluteUrl } from '../lib/site';

/**
 * Keeps crawlers out of personal and order pages. `/v1` and `/uploads` must
 * stay open: Google calls them to render products and their images.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  // SITE_URL is only known when the container runs, not at build time.
  await connection();
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/checkout', '/order-confirmation', '/profile', '/login'],
    },
    sitemap: absoluteUrl('/sitemap.xml'),
  };
}
