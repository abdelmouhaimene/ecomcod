import { Controller, Get, UseGuards } from '@nestjs/common';
import { STOCK_ROLES, type PublicStockAvailability } from '@repo/types';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { StockEntriesService } from './stock-entries.service.js';

/** Per-SKU stock snapshot for the stock pages and POS (stock keepers and managers). */
@Controller({ path: 'admin/stock', version: '1' })
@UseGuards(AdminGuard)
@Roles(...STOCK_ROLES)
export class StockAvailabilityController {
    constructor(private readonly entries: StockEntriesService) { }

    @Get('availability')
    availability(): Promise<PublicStockAvailability<Date>[]> {
        return this.entries.availability();
    }
}
