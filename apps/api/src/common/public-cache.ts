import { Header } from '@nestjs/common';

/**
 * Lets browsers and a CDN reuse a public answer for `seconds`, then serve the
 * old copy while fetching a fresh one in the background. Only for data that
 * is the same for every visitor (never for anything tied to a session).
 */
export const PublicCache = (seconds: number) =>
  Header('Cache-Control', `public, max-age=${seconds}, stale-while-revalidate=${seconds * 10}`);
