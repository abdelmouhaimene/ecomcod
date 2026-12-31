import type { Metadata } from 'next';
import { HomeSections, type HomeData } from '../components/home/home-sections';
import { JsonLd } from '../components/json-ld';
import { catalogApi } from '../lib/api';
import { offerProductIds, resolveMediaUrl } from '../lib/catalog';
import { absoluteUrl } from '../lib/site';
import { loadStoreInfo } from '../lib/store-info';
import type { PublicStoreInfo } from '@repo/types';

export const metadata: Metadata = { alternates: { canonical: '/' } };

async function loadOffers(): Promise<HomeData['offers']> {
  // Never cached: an offer must disappear the moment it ends.
  const offers = await catalogApi.listActiveOffers({ cache: 'no-store' });
  return { offers, products: await catalogApi.getProductsByIds(offerProductIds(offers)) };
}

/**
 * Tells search engines the site's name and, from the dashboard's store
 * details, where the shop is. Without an address it is not a local shop.
 */
function storeJsonLd(store: PublicStoreInfo) {
  const url = absoluteUrl('/');
  const logo = store.logo ? absoluteUrl(resolveMediaUrl(store.logo)) : undefined;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${url}#website`, name: store.name, url },
      {
        '@type': store.address ? 'Store' : 'OnlineStore',
        '@id': `${url}#store`,
        name: store.name,
        url,
        description: store.description || undefined,
        logo,
        image: logo,
        email: store.email || undefined,
        telephone: store.phones[0]?.number,
        address: store.address
          ? { '@type': 'PostalAddress', streetAddress: store.address, addressCountry: 'DZ' }
          : undefined,
        hasMap: (store.address && store.mapLink) || undefined,
        sameAs: store.socialLinks.length > 0 ? store.socialLinks.map((link) => link.url) : undefined,
      },
    ],
  };
}

/** Rendered with its products, so crawlers and slow phones get real content first. */
export default async function HomePage() {
  const [store, offers, categories, products] = await Promise.all([
    loadStoreInfo(),
    loadOffers().catch(() => null),
    catalogApi.listCategories().catch(() => null),
    catalogApi.listProducts({ limit: 9 }).then((page) => page.items).catch(() => null),
  ]);

  return (
    <>
      {store?.name ? (
        <>
          <JsonLd data={storeJsonLd(store)} />
          <h1 className="sr-only">{store.name}</h1>
        </>
      ) : null}
      <HomeSections initial={{ offers, categories, products }} />
    </>
  );
}
