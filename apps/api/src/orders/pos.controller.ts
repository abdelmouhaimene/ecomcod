import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { MANAGER_ROLES, type PublicOrder } from '@repo/types';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard, type RequestWithAdmin } from '../admins/guards/admin.guard.js';
import { OrderDto } from './dto/order.dto.js';
import { OrdersService, type PublicOrderWithDates } from './orders.service.js';

/** Dashboard POS: system and manager only. */
@Controller({ path: 'admin/pos', version: '1' })
@UseGuards(AdminGuard)
@Roles(...MANAGER_ROLES)
export class PosController {
    constructor(private readonly orders: OrdersService) { }

    @Get('orders')
    findAll(): Promise<PublicOrderWithDates[]> {
        return this.orders.findAll();
    }

    @Get('orders/:id')
    findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PublicOrder<Date>> {
        return this.orders.findOne(id);
    }

    @Post('orders')
    @Roles(...MANAGER_ROLES)
    create(@Body() dto: OrderDto, @Req() request: RequestWithAdmin): Promise<PublicOrder<Date>> {
        return this.orders.create(
            { ...dto, source: 'POS' },
            { type: 'ADMIN', id: request.admin?.id ?? null, name: request.admin?.username ?? null },
        );
    }
}
