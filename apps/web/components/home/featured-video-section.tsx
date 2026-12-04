'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { parseYouTubeVideoId } from '@repo/types';
import { useStoreInfo } from '../../context/store-info-context';

/**
 * Optional home-page YouTube section. The dashboard owns both the visibility
 * flag and the link; this component renders nothing while either is missing.
 *
 * Only the video thumbnail loads with the page; YouTube's player (about 1 MB
 * of scripts) loads when the visitor presses play.
 */
export function FeaturedVideoSection() {
  const t = useTranslations('home.video');
  const { store } = useStoreInfo();
  const [playing, setPlaying] = React.useState(false);

  if (!store?.homeVideoEnabled || !store.homeVideoEmbedUrl) return null;
  const videoId = parseYouTubeVideoId(store.homeVideoEmbedUrl);

  return (
    <section className="w-full px-margin max-w-7xl mx-auto">
      <div className="relative overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-container-low/60 p-2 sm:p-3 gold-glow-subtle">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-16 bg-gradient-to-br from-primary/10 via-transparent to-tertiary/10 blur-2xl"
        />
        <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black shadow-2xl">
          {playing || !videoId ? (
            <iframe
              className="absolute inset-0 h-full w-full"
              src={videoId ? `${store.homeVideoEmbedUrl}?autoplay=1` : store.homeVideoEmbedUrl}
              title={t('embedTitle')}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <button
              type="button"
              onClick={() => setPlaying(true)}
              className="group absolute inset-0 h-full w-full"
              aria-label={t('play')}
            >
              <img
                src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
              />
              <span className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-white shadow-xl transition-transform group-hover:scale-110">
                <svg viewBox="0 0 24 24" className="ml-1 h-8 w-8" fill="currentColor" aria-hidden="true">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
