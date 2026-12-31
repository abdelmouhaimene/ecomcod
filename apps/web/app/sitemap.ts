import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { MAX_PRODUCT_PAGE_SIZE, type PublicProduct } from '@repo/types';
import { catalogApi } from '../lib/api';
import { absoluteUrl } from '../lib/site';

async function listAllProducts(): Promise<PublicProduct[]> {
  const products: PublicProduct[] = [];
  for (let page = 1, totalPages = 1; page <= totalPages; page += 1) {
    const result = await catalogApi.listProducts({ page, limit: MAX_PRODUCT_PAGE_SIZE });
    products.push(...result.items);
    totalPages = result.totalPages;
  }
  return products;
}

/**
 * Every public page, read from the API on request. When the API is down this
 * fails on purpose: search engines retry later, instead of reading a sitemap
 * with the products missing.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [products, offers, landingPages] = await Promise.all([
    listAllProducts(),
    catalogApi.listActiveOffers(),
    catalogApi.listLandingPages(),
  ]);

  return [
    ...['/', '/products', '/faq', '/policy'].map((path) => ({ url: absoluteUrl(path) })),
    ...products.map((product) => ({
      url: absoluteUrl(`/products/${product.id}`),
      lastModified: product.updatedAt,
    })),
    ...offers.map((offer) => ({
      url: absoluteUrl(`/offers/${offer.id}`),
      lastModified: offer.updatedAt,
    })),
    ...landingPages.map((page) => ({
      url: absoluteUrl(`/${page.slug}`),
      lastModified: page.updatedAt,
    })),
  ];
}
