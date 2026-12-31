'use client';

import * as React from 'react';
import type { PublicCategory, PublicOffer, PublicProduct } from '@repo/types';
import { CuratedDrops } from './curated-drops';
import { CuratedCategories } from './curated-categories';
import { CategoryProducts } from './category-products';
import { FeaturedVideoSection } from './featured-video-section';
import { ClientAppraisals } from './client-appraisals';
import { GallerySection } from './gallery-section';

/** Data read on the server; null when it failed, so the section loads it itself. */
export interface HomeData {
  offers: { offers: PublicOffer[]; products: PublicProduct[] } | null;
  categories: PublicCategory[] | null;
  products: PublicProduct[] | null;
}

export function HomeSections({ initial }: { initial: HomeData }) {
  const [selectedCategory, setSelectedCategory] = React.useState('');

  return (
    <div className="w-full flex flex-col space-y-9 pt-4 min-h-screen">
      {/* 1. BEST OFFERS & PROMOTIONS SWIPER */}
      <CuratedDrops initial={initial.offers} />

      {/* 2. CATEGORIES + FILTERED PRODUCTS */}
      <CuratedCategories
        initialCategories={initial.categories}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
      >
        <CategoryProducts
          selectedCategory={selectedCategory}
          initialProducts={initial.products}
        />
      </CuratedCategories>

      {/* 3. OPTIONAL YOUTUBE VIDEO (visibility managed from the dashboard) */}
      <FeaturedVideoSection />

      {/* 4. CLIENT REVIEWS & TESTIMONIALS SECTION */}
      <ClientAppraisals />

      {/* 5. HOME GALLERY (visibility managed from the dashboard) */}
      <GallerySection />
    </div>
  );
}
