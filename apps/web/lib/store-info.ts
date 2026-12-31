import { cache } from 'react';
import { connection } from 'next/server';
import type { PublicStoreInfo } from '@repo/types';
import { catalogApi } from './api';

/**
 * Store details for the server-rendered page (metadata, navbar, footer), read
 * once per request and never cached, so dashboard edits show on the next load.
 * null when the API is unavailable.
 */
export const loadStoreInfo = cache(async (): Promise<PublicStoreInfo | null> => {
  await connection();
  try {
    return await catalogApi.getStore({ cache: 'no-store' });
  } catch {
    return null;
  }
});
