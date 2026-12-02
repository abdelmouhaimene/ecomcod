import type { TrackingPlatform } from '@repo/types';
import type { ConversionEvent, PixelCredentials, SendResult } from '../conversion-event.js';
import { sendGoogle } from './google.js';
import { sendMeta } from './meta.js';
import { sendTiktok } from './tiktok.js';

export type PlatformSender = (event: ConversionEvent, credentials: PixelCredentials) => Promise<SendResult>;

export const PLATFORM_SENDERS: Record<TrackingPlatform, PlatformSender> = {
    META: sendMeta,
    TIKTOK: sendTiktok,
    GOOGLE: sendGoogle,
};
