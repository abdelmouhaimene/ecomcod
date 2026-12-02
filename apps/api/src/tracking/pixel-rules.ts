import type {
    PurchaseTrigger,
    TrackingEventName,
    TrackingPixelSettings,
    TrackingPlatform,
} from '@repo/types';
import { BROWSER_RELAY_EVENTS, TRACKING_EVENTS } from '@repo/types';

/** What a pixel id looks like on each platform; catches pasting the wrong value. */
const PIXEL_ID_PATTERNS: Record<TrackingPlatform, { pattern: RegExp; hint: string }> = {
    META: { pattern: /^\d{10,20}$/, hint: 'A Meta pixel (dataset) id is 10-20 digits.' },
    TIKTOK: { pattern: /^[A-Z0-9]{10,30}$/, hint: 'A TikTok pixel code is 10-30 capital letters and digits.' },
    GOOGLE: { pattern: /^(AW|G)-[A-Z0-9]{4,20}$/, hint: 'A Google tag id starts with AW- (Google Ads) or G- (GA4).' },
};

export function pixelIdProblem(platform: TrackingPlatform, pixelId: string): string | null {
    const rule = PIXEL_ID_PATTERNS[platform];
    return rule.pattern.test(pixelId) ? null : rule.hint;
}

export const DEFAULT_EVENTS: TrackingEventName[] = [...TRACKING_EVENTS];

export const isRelayEvent = (name: TrackingEventName): boolean =>
    (BROWSER_RELAY_EVENTS as readonly string[]).includes(name);

/** Settings are kept per platform only; unknown keys and empty labels are dropped. */
export function cleanSettings(platform: TrackingPlatform, settings: TrackingPixelSettings | undefined): TrackingPixelSettings {
    if (platform !== 'GOOGLE' || !settings) return {};
    const labels: Partial<Record<TrackingEventName, string>> = {};
    for (const name of TRACKING_EVENTS) {
        const label = settings.conversionLabels?.[name]?.trim();
        if (label) labels[name] = label.slice(0, 100);
    }
    const measurementId = settings.measurementId?.trim().toUpperCase();
    return {
        ...(Object.keys(labels).length > 0 ? { conversionLabels: labels } : {}),
        ...(measurementId ? { measurementId } : {}),
        enhancedConversions: settings.enhancedConversions ?? false,
    };
}

export function settingsProblem(platform: TrackingPlatform, pixelId: string, settings: TrackingPixelSettings): string | null {
    if (platform !== 'GOOGLE') return null;
    if (settings.measurementId && !/^G-[A-Z0-9]{4,20}$/.test(settings.measurementId)) {
        return 'The GA4 measurement id starts with G-.';
    }
    if (pixelId.startsWith('AW-') && settings.conversionLabels) {
        const bad = Object.values(settings.conversionLabels).find((label) => !/^[A-Za-z0-9_-]{4,100}$/.test(label ?? ''));
        if (bad) return `"${bad}" is not a conversion label (copy only the part after the slash in send_to).`;
    }
    return null;
}

interface PixelShape {
    platform: TrackingPlatform;
    enabled: boolean;
    browserEnabled: boolean;
    serverEnabled: boolean;
    accessTokenEncrypted: string | null;
    events: TrackingEventName[];
    purchaseTrigger: PurchaseTrigger;
    settings: TrackingPixelSettings;
}

/** The server can deliver events for this pixel at all. */
export function canSendFromServer(pixel: PixelShape): boolean {
    if (!pixel.enabled || !pixel.serverEnabled || !pixel.accessTokenEncrypted) return false;
    return pixel.platform !== 'GOOGLE' || !!pixel.settings.measurementId;
}

/** The order-placement event of this pixel: Purchase when placement counts as a sale, else Lead. */
export function placementEvent(pixel: Pick<PixelShape, 'purchaseTrigger'>): 'Purchase' | 'Lead' {
    return pixel.purchaseTrigger === 'PLACED' ? 'Purchase' : 'Lead';
}

/**
 * Which server events a pixel gets for an order moment.
 * - Meta and TikTok deduplicate browser and server copies by event id, so
 *   they always get the server copy.
 * - GA4 does not deduplicate Measurement Protocol hits, so Google gets from
 *   the server only what the browser cannot send: placement events when the
 *   browser tag is off, and Purchases on confirmation/delivery.
 */
export function orderEventsFor(
    pixel: PixelShape,
    moment: 'PLACED' | 'CONFIRMED' | 'DELIVERED',
): TrackingEventName[] {
    if (!canSendFromServer(pixel)) return [];
    let name: TrackingEventName | null = null;
    if (moment === 'PLACED') {
        name = placementEvent(pixel);
        if (pixel.platform === 'GOOGLE' && pixel.enabled && pixel.browserEnabled) name = null;
    } else if (pixel.purchaseTrigger === moment) {
        name = 'Purchase';
    }
    return name && pixel.events.includes(name) ? [name] : [];
}

/**
 * Browser events mirrored by the server: Meta and TikTok only (deduplicated
 * there). A server-only pixel (browser tag off) still gets them this way.
 */
export function relaysBrowserEvent(pixel: PixelShape, name: TrackingEventName): boolean {
    return (
        pixel.platform !== 'GOOGLE' &&
        canSendFromServer(pixel) &&
        isRelayEvent(name) &&
        pixel.events.includes(name)
    );
}
