'use client';

import * as React from 'react';
import type { PublicStoreInfo } from '@repo/types';
import { catalogApi } from '../lib/api';

interface StoreInfoContextValue {
  /** null until loaded, and also when the store API is unavailable. */
  store: PublicStoreInfo | null;
  loading: boolean;
  reload: () => void;
}

const StoreInfoContext = React.createContext<StoreInfoContextValue>({
  store: null,
  loading: true,
  reload: () => undefined,
});

/**
 * Shares the dashboard-managed store details with the header and footer. They
 * come with the server-rendered page, so the real name shows from the start;
 * the browser only fetches them when the server could not.
 */
export function StoreInfoProvider({
  initialStore,
  children,
}: {
  initialStore: PublicStoreInfo | null;
  children: React.ReactNode;
}) {
  const [store, setStore] = React.useState<PublicStoreInfo | null>(initialStore);
  const [loading, setLoading] = React.useState(initialStore === null);

  const load = React.useCallback(() => {
    let cancelled = false;
    setLoading(true);
    void catalogApi
      .getStore()
      .then((data) => {
        if (!cancelled) setStore(data);
      })
      .catch(() => {
        // Store details are decorative in the chrome; fall back to translations.
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const needsLoad = initialStore === null;
  React.useEffect(() => (needsLoad ? load() : undefined), [load, needsLoad]);

  const value = React.useMemo(() => ({ store, loading, reload: () => { load(); } }), [load, loading, store]);
  return <StoreInfoContext.Provider value={value}>{children}</StoreInfoContext.Provider>;
}

export function useStoreInfo(): StoreInfoContextValue {
  return React.useContext(StoreInfoContext);
}
