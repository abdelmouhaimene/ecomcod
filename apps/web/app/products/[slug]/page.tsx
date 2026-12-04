import type { Metadata } from 'next';
import { cache, Suspense } from 'react';
import { findProduct, getAvailableSkus, getPrimaryImageUrl } from '../../../lib/catalog';
import ProductDetails, { ProductDetailsSkeleton } from './product-details';

type Props = { params: Promise<{ slug: string }> };

/** One lookup per request, shared by the metadata and the page. */
const loadProduct = cache((slug: string) => findProduct(slug));

const summary = (text: string | null | undefined): string | undefined =>
  text ? text.replace(/\s+/g, ' ').trim().slice(0, 160) || undefined : undefined;

/**
 * Title, description and share image come from the server, so links shared
 * on Facebook, WhatsApp or Instagram show the product and search engines
 * index it. The page itself still renders in the browser.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await loadProduct((await params).slug);
  if (!product) return { title: 'Product not found', robots: { index: false } };

  const image = getPrimaryImageUrl(product);
  const description = summary(product.subtitle) ?? summary(product.description);
  return {
    title: product.name,
    description,
    alternates: { canonical: `/products/${product.id}` },
    openGraph: {
      type: 'website',
      title: product.name,
      description,
      images: image ? [{ url: image, alt: product.name }] : undefined,
    },
    twitter: { card: image ? 'summary_large_image' : 'summary', title: product.name, description },
  };
}

export default async function ProductDetailsPage({ params }: Props) {
  const product = await loadProduct((await params).slug);
  const jsonLd = product
    ? {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.name,
        sku: product.ref || undefined,
        description: summary(product.description) ?? summary(product.subtitle),
        image: product.images.map((image) => getPrimaryImageUrl({ ...product, images: [image] })).filter(Boolean),
        offers: {
          '@type': 'Offer',
          price: product.price,
          priceCurrency: 'DZD',
          availability:
            getAvailableSkus(product).length > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        },
      }
    : null;

  return (
    <>
      {jsonLd ? (
        <script
          type="application/ld+json"
          // `<` is escaped so product text can never close the script tag.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />
      ) : null}
      <Suspense fallback={<ProductDetailsSkeleton />}>
        <ProductDetails />
      </Suspense>
    </>
  );
}
