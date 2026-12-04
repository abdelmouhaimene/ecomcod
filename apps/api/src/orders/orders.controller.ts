import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import type { PublicOrder } from '@repo/types';
import type { Request } from 'express';
import { clientIp, userAgentOf } from '../common/request-context.js';
import { SessionGuard, type RequestWithUser } from '../auth/shared/session.guard.js';
import { SESSION_COOKIE, SessionService } from '../auth/shared/session.service.js';
import { OrderDto } from './dto/order.dto.js';
import type { OrderActor } from './order-mapper.js';
import { OrdersService } from './orders.service.js';
import { normalizePhone, RateLimit } from '../common/rate-limit.js';

/**
 * Storefront orders. Guests and signed-in customers can both order; a
 * signed-in customer's order is linked to their account and visible only
 * to them. The source is forced so clients cannot create POS orders.
 */
@Controller({ path: 'orders', version: '1' })
export class OrdersController {
    constructor(
        private readonly orders: OrdersService,
        private readonly sessions: SessionService,
    ) { }

    /** Signed-in customer id, if any; never fails for guests. */
    private async optionalUserId(request: Request): Promise<string | null> {
        const token = request.cookies?.[SESSION_COOKIE] as string | undefined;
        return token ? this.sessions.getUserId(token) : null;
    }

    // Stops fake cash-on-delivery order floods; a real customer rarely
    // orders more than a few times a day.
    @Post()
    @RateLimit(
        { limit: 5, windowS: 600 },
        { limit: 20, windowS: 86400 },
        { limit: 5, windowS: 86400, by: 'customerPhone', normalize: normalizePhone },
    )
    async create(@Body() dto: OrderDto, @Req() request: Request): Promise<PublicOrder<Date>> {
        const userId = await this.optionalUserId(request);
        const actor: OrderActor = { type: 'CUSTOMER', id: userId, name: null };
        // IP and user agent let ad platforms match the order to the ad click.
        const attribution = { ...dto.attribution, ip: clientIp(request), userAgent: userAgentOf(request) };
        return this.orders.create({ ...dto, source: 'WEB', attribution }, actor, userId);
    }

    /** The signed-in customer's orders, newest first. */
    @Get('mine')
    @UseGuards(SessionGuard)
    mine(@Req() request: RequestWithUser): Promise<PublicOrder<Date>[]> {
        return this.orders.listForUser(request.user!.id);
    }

    @Get(':id')
    @RateLimit({ limit: 30, windowS: 60 })
    async findOne(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<PublicOrder<Date>> {
        return this.orders.findForCustomer(id, await this.optionalUserId(request));
    }

    /** Customers can cancel their own order until it is confirmed. */
    @Post(':id/cancel')
    @RateLimit({ limit: 10, windowS: 600 })
    @HttpCode(200)
    @UseGuards(SessionGuard)
    cancel(@Param('id', ParseUUIDPipe) id: string, @Req() request: RequestWithUser): Promise<PublicOrder<Date>> {
        const user = request.user!;
        return this.orders.cancelByCustomer(id, { type: 'CUSTOMER', id: user.id, name: user.fullName ?? user.email ?? null });
    }
}
