import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
    AdminTrackingPixel,
    BrowserRelayEventName,
    PublicTrackingConfig,
    TrackingEventName,
    TrackingTestResult,
} from '@repo/types';
import { BROWSER_RELAY_EVENTS } from '@repo/types';
import { randomUUID } from 'node:crypto';
import { QueryFailedError, type Repository } from 'typeorm';
import { SecretsCipher } from '../common/secrets-cipher.js';
import type { ConversionEvent, PixelCredentials } from './conversion-event.js';
import type { TrackingPixelDto } from './dto/tracking.dto.js';
import { TrackingEvent } from './entities/tracking-event.entity.js';
import { TrackingPixel } from './entities/tracking-pixel.entity.js';
import {
    canSendFromServer,
    cleanSettings,
    DEFAULT_EVENTS,
    pixelIdProblem,
    placementEvent,
    relaysBrowserEvent,
    settingsProblem,
} from './pixel-rules.js';
import { PLATFORM_SENDERS } from './platforms/index.js';

export const STORE_CURRENCY = 'DZD';
const CONFIG_TTL_MS = 60_000;

export function toAdminPixel(pixel: TrackingPixel): AdminTrackingPixel<Date> {
    return {
        id: pixel.id,
        platform: pixel.platform,
        name: pixel.name,
        pixelId: pixel.pixelId,
        enabled: pixel.enabled,
        browserEnabled: pixel.browserEnabled,
        serverEnabled: pixel.serverEnabled,
        hasAccessToken: !!pixel.accessTokenEncrypted,
        testEventCode: pixel.testEventCode,
        events: pixel.events,
        purchaseTrigger: pixel.purchaseTrigger,
        settings: pixel.settings ?? {},
        lastSentAt: pixel.lastSentAt,
        lastError: pixel.lastError,
        lastErrorAt: pixel.lastErrorAt,
        createdAt: pixel.createdAt,
        updatedAt: pixel.updatedAt,
    };
}

/** Pixel settings (dashboard) and the storefront's public view of them. */
@Injectable()
export class TrackingPixelsService {
    private publicConfig: { value: PublicTrackingConfig; expiresAt: number } | null = null;
    private serverPixels: { value: TrackingPixel[]; expiresAt: number } | null = null;

    constructor(
        @InjectRepository(TrackingPixel) private readonly pixels: Repository<TrackingPixel>,
        @InjectRepository(TrackingEvent) private readonly events: Repository<TrackingEvent>,
        private readonly cipher: SecretsCipher,
    ) { }

    async list(): Promise<AdminTrackingPixel<Date>[]> {
        const rows = await this.pixels.find({ order: { platform: 'ASC', createdAt: 'ASC' } });
        return rows.map(toAdminPixel);
    }

    async create(dto: TrackingPixelDto): Promise<AdminTrackingPixel<Date>> {
        const pixel = this.pixels.create({
            platform: dto.platform,
            name: dto.name,
            pixelId: dto.pixelId,
            enabled: dto.enabled ?? true,
            browserEnabled: dto.browserEnabled ?? true,
            serverEnabled: dto.serverEnabled ?? false,
            accessTokenEncrypted: null,
            testEventCode: dto.testEventCode?.trim() || null,
            events: dto.events ? unique(dto.events) : DEFAULT_EVENTS,
            purchaseTrigger: dto.purchaseTrigger ?? 'PLACED',
            settings: cleanSettings(dto.platform, dto.settings),
        });
        if (dto.accessToken) pixel.accessTokenEncrypted = this.cipher.encrypt(dto.accessToken);
        this.validate(pixel);
        return toAdminPixel(await this.save(pixel));
    }

    async update(id: string, dto: TrackingPixelDto): Promise<AdminTrackingPixel<Date>> {
        const pixel = await this.find(id);
        if (dto.platform !== pixel.platform) {
            throw new BadRequestException('The platform of a pixel cannot change; add a new pixel instead.');
        }
        Object.assign(pixel, {
            name: dto.name,
            pixelId: dto.pixelId,
            ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
            ...(dto.browserEnabled !== undefined ? { browserEnabled: dto.browserEnabled } : {}),
            ...(dto.serverEnabled !== undefined ? { serverEnabled: dto.serverEnabled } : {}),
            ...(dto.testEventCode !== undefined ? { testEventCode: dto.testEventCode?.trim() || null } : {}),
            ...(dto.events !== undefined ? { events: unique(dto.events) } : {}),
            ...(dto.purchaseTrigger !== undefined ? { purchaseTrigger: dto.purchaseTrigger } : {}),
            ...(dto.settings !== undefined ? { settings: cleanSettings(pixel.platform, dto.settings) } : {}),
        });
        // Omitted keeps the stored token; an empty string removes it.
        if (dto.accessToken !== undefined) {
            pixel.accessTokenEncrypted = dto.accessToken ? this.cipher.encrypt(dto.accessToken) : null;
        }
        this.validate(pixel);
        return toAdminPixel(await this.save(pixel));
    }

    async remove(id: string): Promise<void> {
        const pixel = await this.find(id);
        await this.pixels.remove(pixel);
        this.invalidate();
    }

    /** Browser-safe settings; cached briefly because every page view asks for it. */
    async getPublicConfig(): Promise<PublicTrackingConfig> {
        if (this.publicConfig && this.publicConfig.expiresAt > Date.now()) return this.publicConfig.value;
        const rows = await this.pixels.find({ where: { enabled: true }, order: { createdAt: 'ASC' } });
        const relay = new Set<BrowserRelayEventName>();
        for (const pixel of rows) {
            for (const name of BROWSER_RELAY_EVENTS) if (relaysBrowserEvent(pixel, name)) relay.add(name);
        }
        const value: PublicTrackingConfig = {
            currency: STORE_CURRENCY,
            pixels: rows
                .filter((pixel) => pixel.browserEnabled)
                .map((pixel) => ({
                    platform: pixel.platform,
                    pixelId: pixel.pixelId,
                    events: pixel.events,
                    purchaseOnPlacement: placementEvent(pixel) === 'Purchase',
                    ...(pixel.platform === 'GOOGLE'
                        ? {
                            conversionLabels: pixel.settings.conversionLabels ?? {},
                            enhancedConversions: pixel.settings.enhancedConversions ?? false,
                        }
                        : {}),
                })),
            relayEvents: BROWSER_RELAY_EVENTS.filter((name) => relay.has(name)),
        };
        this.publicConfig = { value, expiresAt: Date.now() + CONFIG_TTL_MS };
        return value;
    }

    /** Enabled pixels with server delivery set up (cached like the public config). */
    async serverReadyPixels(): Promise<TrackingPixel[]> {
        if (this.serverPixels && this.serverPixels.expiresAt > Date.now()) return this.serverPixels.value;
        const rows = (await this.pixels.find({ where: { enabled: true, serverEnabled: true } })).filter(canSendFromServer);
        this.serverPixels = { value: rows, expiresAt: Date.now() + CONFIG_TTL_MS };
        return rows;
    }

    credentialsOf(pixel: TrackingPixel, debug = false): PixelCredentials {
        if (!pixel.accessTokenEncrypted) throw new BadRequestException('Save the access token of this pixel first.');
        return {
            pixelId: pixel.pixelId,
            accessToken: this.cipher.decrypt(pixel.accessTokenEncrypted),
            testEventCode: pixel.testEventCode,
            measurementId: pixel.settings.measurementId,
            debug,
        };
    }

    /**
     * Sends one sample event right away. Meta and TikTok need a test event
     * code so the sample lands in "Test events" instead of real reporting;
     * Google uses the GA4 validation endpoint, which records nothing.
     */
    async test(id: string, eventName: TrackingEventName = 'Purchase'): Promise<TrackingTestResult> {
        const pixel = await this.find(id);
        if (!pixel.serverEnabled) throw new BadRequestException('Turn on server events for this pixel first.');
        if (pixel.platform === 'GOOGLE' && !pixel.settings.measurementId) {
            throw new BadRequestException('Set the GA4 measurement id (G-...) used for server events first.');
        }
        if (pixel.platform !== 'GOOGLE' && !pixel.testEventCode) {
            throw new BadRequestException(
                'Add the test event code from the platform\'s "Test events" screen first, so the test is not counted as a real sale.',
            );
        }
        const credentials = this.credentialsOf(pixel, true);
        const eventId = `test-${randomUUID()}`;
        const event = sampleEvent(eventName, eventId);
        const result = await PLATFORM_SENDERS[pixel.platform](event, credentials);
        const now = new Date();

        await this.events.save(
            this.events.create({
                pixelId: pixel.id,
                platform: pixel.platform,
                eventName,
                eventId,
                origin: 'TEST',
                orderId: null,
                orderNumber: null,
                payload: event,
                status: result.ok ? 'SENT' : 'FAILED',
                attempts: 1,
                nextAttemptAt: now,
                lastError: result.ok ? null : result.message,
                response: result.response,
                sentAt: result.ok ? now : null,
            }),
        );
        await this.pixels.update(
            pixel.id,
            result.ok ? { lastSentAt: now, lastError: null, lastErrorAt: null } : { lastError: result.message, lastErrorAt: now },
        );
        return { ok: result.ok, eventName, eventId, message: result.message, response: result.response };
    }

    invalidate(): void {
        this.publicConfig = null;
        this.serverPixels = null;
    }

    private async find(id: string): Promise<TrackingPixel> {
        const pixel = await this.pixels.findOne({ where: { id } });
        if (!pixel) throw new NotFoundException('Pixel not found');
        return pixel;
    }

    private validate(pixel: TrackingPixel): void {
        if (pixel.platform === 'TIKTOK') pixel.pixelId = pixel.pixelId.toUpperCase();
        if (pixel.platform === 'GOOGLE') pixel.pixelId = pixel.pixelId.toUpperCase();
        const problem = pixelIdProblem(pixel.platform, pixel.pixelId) ?? settingsProblem(pixel.platform, pixel.pixelId, pixel.settings);
        if (problem) throw new BadRequestException(problem);
        if (pixel.serverEnabled && !pixel.accessTokenEncrypted) {
            const secret = pixel.platform === 'GOOGLE' ? 'the GA4 API secret' : 'the access token';
            throw new BadRequestException(`Server events need ${secret}.`);
        }
        if (pixel.serverEnabled && pixel.platform === 'GOOGLE' && !pixel.settings.measurementId) {
            throw new BadRequestException('Server events for Google need the GA4 measurement id (G-...).');
        }
        if (pixel.purchaseTrigger !== 'PLACED' && !pixel.serverEnabled) {
            throw new BadRequestException(
                'Counting a purchase at confirmation or delivery happens on the server: turn on server events for this pixel.',
            );
        }
    }

    private async save(pixel: TrackingPixel): Promise<TrackingPixel> {
        try {
            const saved = await this.pixels.save(pixel);
            this.invalidate();
            return saved;
        } catch (error) {
            if (error instanceof QueryFailedError && (error as { code?: string }).code === '23505') {
                throw new ConflictException('This pixel is already connected.');
            }
            throw error;
        }
    }
}

function unique<T>(values: T[]): T[] {
    return [...new Set(values)];
}

/** A realistic but fake order, so the platform shows what a real one carries. */
export function sampleEvent(name: TrackingEventName, eventId: string): ConversionEvent {
    return {
        name,
        eventId,
        eventTime: Math.floor(Date.now() / 1000),
        sourceUrl: 'https://example.com/checkout',
        user: {
            phone: '0555000000',
            firstName: 'Test',
            lastName: 'Client',
            city: 'Alger Centre',
            state: 'Alger',
            country: 'dz',
            externalId: 'test-customer',
            ip: '105.96.0.1',
            userAgent: 'Mozilla/5.0 (test event)',
        },
        currency: STORE_CURRENCY,
        value: 4500,
        orderId: eventId,
        contents: [{ id: 'test-product', name: 'Test product', quantity: 1, price: 4500 }],
    };
}
