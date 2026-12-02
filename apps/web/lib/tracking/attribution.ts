import type { TrackingAttribution } from '@repo/types';

/**
 * First-party ad identifiers. Pixels set their own cookies (`_fbp`, `_ttp`,
 * `_ga`); the click ids from ad links are kept here so a sale confirmed days
 * later on the phone is still attributed to the ad that brought the visitor.
 */

const DAY_S = 24 * 60 * 60;

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const entry = part.trim();
    if (entry.startsWith(prefix)) {
      try {
        return decodeURIComponent(entry.slice(prefix.length)) || undefined;
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function writeCookie(name: string, value: string, maxAgeDays: number): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${maxAgeDays * DAY_S}; Path=/; SameSite=Lax${secure}`;
}

const CLICK_ID = /^[A-Za-z0-9_.\-]{4,500}$/;

/** Saves ad click ids from the landing URL. Called once per page load. */
export function captureClickIds(): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);

  const fbclid = params.get('fbclid');
  // Meta's format: fb.<subdomain index>.<creation ms>.<fbclid>. Kept if the same click.
  if (fbclid && CLICK_ID.test(fbclid) && !readCookie('_fbc')?.endsWith(`.${fbclid}`)) {
    writeCookie('_fbc', `fb.1.${Date.now()}.${fbclid}`, 90);
  }
  const ttclid = params.get('ttclid');
  if (ttclid && CLICK_ID.test(ttclid)) writeCookie('_ttclid', ttclid, 30);
  const gclid = params.get('gclid');
  if (gclid && CLICK_ID.test(gclid)) writeCookie('_gclid', gclid, 90);
}

/** Everything the server needs to match an event to an ad click. */
export function currentAttribution(): TrackingAttribution {
  if (typeof window === 'undefined') return {};
  const value: TrackingAttribution = {
    fbp: readCookie('_fbp'),
    fbc: readCookie('_fbc'),
    ttp: readCookie('_ttp'),
    ttclid: readCookie('_ttclid'),
    gclid: readCookie('_gclid'),
    gaClientId: readCookie('_ga'),
    sourceUrl: window.location.href.slice(0, 1000),
    referrer: document.referrer ? document.referrer.slice(0, 1000) : undefined,
  };
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== '')
  ) as TrackingAttribution;
}
