'use client';

import * as React from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import type { TrackingContent, TrackingEventName } from '@repo/types';
import { initTracking, trackEvent } from '../../lib/tracking/tracker';

/** Loads the ad pixels once and sends a PageView on every route change. */
function PageViews() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();

  React.useEffect(() => {
    void initTracking();
  }, []);

  React.useEffect(() => {
    trackEvent('PageView', {}, `${pathname}?${query}`);
  }, [pathname, query]);

  return null;
}

export function TrackingProvider() {
  // useSearchParams needs a Suspense boundary so static pages still prerender.
  return (
    <React.Suspense fallback={null}>
      <PageViews />
    </React.Suspense>
  );
}

/**
 * Fires one event when `trackKey` changes (e.g. a product id), for pages
 * rendered on the server or views that load their data asynchronously.
 */
export function TrackOnView({
  name,
  trackKey,
  value,
  contents,
  searchString,
}: {
  name: TrackingEventName;
  trackKey: string;
  value?: number;
  contents?: TrackingContent[];
  searchString?: string;
}) {
  const data = React.useRef({ value, contents, searchString });
  data.current = { value, contents, searchString };

  React.useEffect(() => {
    if (!trackKey) return;
    trackEvent(name, data.current, trackKey);
  }, [name, trackKey]);

  return null;
}
