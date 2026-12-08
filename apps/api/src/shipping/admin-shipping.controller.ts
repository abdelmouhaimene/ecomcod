import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import {
    ORDER_ROLES,
    MANAGER_ROLES,
    type CarrierLocationSummary,
    type CarrierSummary,
    type LocationSyncReport,
    type ShippingGeoReference,
    type ShippingQuoteResponse,
    type StopDeskOption,
} from '@repo/types';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { ShippingClient } from './shipping.client.js';

/**
 * Dashboard access to the shipping service. Bodies are forwarded as-is: the
 * shipping service validates them (and owns the carrier credentials).
 * Reading is open to every admin; changes need system or manager.
 */
@Controller({ path: 'admin/shipping', version: '1' })
@UseGuards(AdminGuard)
@Roles(...MANAGER_ROLES)
export class AdminShippingController {
    constructor(private readonly shipping: ShippingClient) { }

    @Get('geography')
    // The orders page needs wilayas and communes to edit an address.
    @Roles(...ORDER_ROLES)
    geography(): Promise<ShippingGeoReference> {
        return this.shipping.get('geography/reference');
    }

    @Get('carriers')
    carriers(): Promise<CarrierSummary[]> {
        return this.shipping.get('carriers');
    }

    @Get('carriers/:code')
    carrier(@Param('code') code: string): Promise<CarrierSummary> {
        return this.shipping.get(`carriers/${encodeURIComponent(code)}`);
    }

    @Put('carriers/:code')
    @Roles(...MANAGER_ROLES)
    saveCarrier(@Param('code') code: string, @Body() body: Record<string, unknown>): Promise<CarrierSummary> {
        return this.shipping.put(`carriers/${encodeURIComponent(code)}`, body);
    }

    @Delete('carriers/:code')
    @HttpCode(204)
    @Roles(...MANAGER_ROLES)
    removeCarrier(@Param('code') code: string): Promise<void> {
        return this.shipping.delete(`carriers/${encodeURIComponent(code)}`);
    }

    @Post('carriers/:code/test')
    @HttpCode(200)
    @Roles(...MANAGER_ROLES)
    testCarrier(@Param('code') code: string): Promise<CarrierSummary> {
        return this.shipping.post(`carriers/${encodeURIComponent(code)}/test`);
    }

    @Post('carriers/:code/locations/sync')
    @HttpCode(200)
    @Roles(...MANAGER_ROLES)
    sync(@Param('code') code: string): Promise<LocationSyncReport> {
        return this.shipping.post(`carriers/${encodeURIComponent(code)}/locations/sync`);
    }

    @Get('carriers/:code/locations')
    locations(
        @Param('code') code: string,
        @Query('kind') kind?: string,
        @Query('matchStatus') matchStatus?: string,
    ): Promise<CarrierLocationSummary[]> {
        return this.shipping.get(`carriers/${encodeURIComponent(code)}/locations`, { kind, matchStatus });
    }

    @Get('carriers/:code/stop-desks')
    stopDesks(@Param('code') code: string, @Query('communeCode') communeCode: string): Promise<StopDeskOption[]> {
        return this.shipping.get(`carriers/${encodeURIComponent(code)}/stop-desks`, { communeCode });
    }

    @Patch('locations/:id')
    @Roles(...MANAGER_ROLES)
    setMatch(@Param('id') id: string, @Body() body: Record<string, unknown>): Promise<CarrierLocationSummary> {
        return this.shipping.patch(`locations/${encodeURIComponent(id)}`, body);
    }

    /** Lets the dashboard try a destination before checkout uses it. */
    @Post('quotes')
    @HttpCode(200)
    quote(@Body() body: Record<string, unknown>): Promise<ShippingQuoteResponse> {
        return this.shipping.post('quotes', body);
    }
}
