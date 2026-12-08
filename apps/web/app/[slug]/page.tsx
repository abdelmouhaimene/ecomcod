import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, Suspense } from 'react';
import { LANDING_SLUG_PATTERN, type PublicLandingPage } from '@repo/types';
import { ApiError, catalogApi } from '../../lib/api';
import { resolveMediaUrl } from '../../lib/catalog';
import OfferDetails, { OfferDetailsSkeleton } from '../offers/[id]/offer-details';
import ProductDetails, { ProductDetailsSkeleton } from '../products/[slug]/product-details';

type Props = { params: Promise<{ slug: string }> };

/**
 * Landing pages live at the store root (`/buytshirt`). Fixed routes such as
 * `/products` or `/faq` always win over this dynamic segment, and the API
 * refuses those names as landing links, so the two never collide.
 */
const loadLandingPage = cache(async (rawSlug: string): Promise<PublicLandingPage | null> => {
  let slug = rawSlug;
  try {
    slug = decodeURIComponent(rawSlug);
  } catch {
    return null;
  }
  slug = slug.toLowerCase();
  if (!LANDING_SLUG_PATTERN.test(slug)) return null;

  try {
    return await catalogApi.getLandingPage(slug);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await loadLandingPage((await params).slug).catch(() => null);
  if (!page) return { title: 'Page not found', robots: { index: false } };

  const image = resolveMediaUrl(page.images[0]);
  return {
    title: page.title,
    alternates: { canonical: `/${page.slug}` },
    openGraph: {
      type: 'website',
      title: page.title,
      images: image ? [{ url: image, alt: page.title }] : undefined,
    },
    twitter: { card: image ? 'summary_large_image' : 'summary', title: page.title },
  };
}

export default async function LandingPage({ params }: Props) {
  const page = await loadLandingPage((await params).slug);
  if (!page) notFound();

  return (
    <>
      <section aria-label={page.title} className="w-full max-w-3xl mx-auto">
        {page.images.map((image, index) => (
          // Full-width images, one under the other, with no gaps so a series
          // of slices reads as a single long visual.
          <img
            key={`${image}-${index}`}
            src={resolveMediaUrl(image)}
            alt={index === 0 ? page.title : ''}
            loading={index === 0 ? 'eager' : 'lazy'}
            fetchPriority={index === 0 ? 'high' : undefined}
            decoding="async"
            className="block w-full h-auto"
          />
        ))}
      </section>

      {page.targetType === 'PRODUCT' && page.productId ? (
        <Suspense fallback={<ProductDetailsSkeleton />}>
          <ProductDetails slug={page.productId} />
        </Suspense>
      ) : page.offerId ? (
        <Suspense fallback={<OfferDetailsSkeleton />}>
          <OfferDetails id={page.offerId} />
        </Suspense>
      ) : null}
    </>
  );
}
