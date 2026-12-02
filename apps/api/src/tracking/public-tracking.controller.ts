import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Inject, Post, Req } from '@nestjs/common';
import type { PublicTrackingConfig } from '@repo/types';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import { SESSION_COOKIE, SessionService } from '../auth/shared/session.service.js';
import { clientIp, userAgentOf } from '../common/request-context.js';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import { ConversionsService } from './conversions.service.js';
import { TrackingBrowserEventDto } from './dto/tracking.dto.js';
import { TrackingPixelsService } from './tracking-pixels.service.js';

/** Events per visitor IP per minute: generous for real browsing, stops floods. */
const RELAY_LIMIT_PER_MINUTE = 240;

/** Storefront side: which pixels to load, and the server mirror of browser events. */
@Controller({ path: 'tracking', version: '1' })
export class PublicTrackingController {
    constructor(
        private readonly pixels: TrackingPixelsService,
        private readonly conversions: ConversionsService,
        private readonly sessions: SessionService,
        @Inject(REDIS_CLIENT) private readonly redis: Redis,
    ) { }

    @Get('config')
    config(): Promise<PublicTrackingConfig> {
        return this.pixels.getPublicConfig();
    }

    @Post('events')
    @HttpCode(202)
    async event(@Body() dto: TrackingBrowserEventDto, @Req() request: Request): Promise<{ queued: number }> {
        const ip = clientIp(request);
        await this.rateLimit(ip);
        const token = request.cookies?.[SESSION_COOKIE] as string | undefined;
        const userId = token ? await this.sessions.getUserId(token) : null;
        const queued = await this.conversions.onBrowserEvent(dto, { ip, userAgent: userAgentOf(request), userId });
        return { queued };
    }

    private async rateLimit(ip: string | null): Promise<void> {
        if (!ip) return;
        const key = `tracking:relay:${ip}:${Math.floor(Date.now() / 60_000)}`;
        let count = 0;
        try {
            count = await this.redis.incr(key);
            if (count === 1) await this.redis.expire(key, 70);
        } catch {
            return; // Redis down: tracking must not fail the page.
        }
        if (count > RELAY_LIMIT_PER_MINUTE) throw new HttpException('Too many events', HttpStatus.TOO_MANY_REQUESTS);
    }
}
