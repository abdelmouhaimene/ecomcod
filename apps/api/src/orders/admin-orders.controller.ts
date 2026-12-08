import {
    Body,
    Controller,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
    Query,
    Req,
    Res,
    UseGuards,
} from '@nestjs/common';
import { ORDER_ROLES, type AdminOrder, type AdminOrderList } from '@repo/types';
import type { Response } from 'express';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard, type RequestWithAdmin } from '../admins/guards/admin.guard.js';
import {
    AdminOrderListQueryDto,
    OrderCancelDto,
    OrderEditDto,
    OrderNoteDto,
    OrderOptionalNoteDto,
    OrderPostponeDto,
} from './dto/admin-order.dto.js';
import { OrderLifecycleService } from './order-lifecycle.service.js';
import type { OrderActor } from './order-mapper.js';

function actorOf(request: RequestWithAdmin): OrderActor {
    return { type: 'ADMIN', id: request.admin?.id ?? null, name: request.admin?.username ?? null };
}

/**
 * Order follow-up for every admin role: confirmation agents call customers
 * and update orders; managers and the system admin do the same.
 */
@Controller({ path: 'admin/orders', version: '1' })
@UseGuards(AdminGuard)
@Roles(...ORDER_ROLES)
export class AdminOrdersController {
    constructor(private readonly lifecycle: OrderLifecycleService) { }

    @Get()
    list(@Query() query: AdminOrderListQueryDto): Promise<AdminOrderList<Date>> {
        return this.lifecycle.list(query);
    }

    @Get(':id')
    detail(@Param('id', ParseUUIDPipe) id: string): Promise<AdminOrder<Date>> {
        return this.lifecycle.detail(id);
    }

    @Patch(':id')
    edit(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: OrderEditDto,
        @Req() request: RequestWithAdmin,
    ): Promise<AdminOrder<Date>> {
        return this.lifecycle.edit(id, actorOf(request), dto);
    }

    @Post(':id/confirm')
    @HttpCode(200)
    confirm(@Param('id', ParseUUIDPipe) id: string, @Req() request: RequestWithAdmin): Promise<AdminOrder<Date>> {
        return this.lifecycle.confirm(id, actorOf(request));
    }

    @Post(':id/no-answer')
    @HttpCode(200)
    noAnswer(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: OrderOptionalNoteDto,
        @Req() request: RequestWithAdmin,
    ): Promise<AdminOrder<Date>> {
        return this.lifecycle.noAnswer(id, actorOf(request), dto.note);
    }

    @Post(':id/postpone')
    @HttpCode(200)
    postpone(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: OrderPostponeDto,
        @Req() request: RequestWithAdmin,
    ): Promise<AdminOrder<Date>> {
        return this.lifecycle.postpone(id, actorOf(request), new Date(dto.postponedUntil), dto.note);
    }

    @Post(':id/cancel')
    @HttpCode(200)
    cancel(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: OrderCancelDto,
        @Req() request: RequestWithAdmin,
    ): Promise<AdminOrder<Date>> {
        return this.lifecycle.cancel(id, actorOf(request), dto.reason);
    }

    @Post(':id/return')
    @HttpCode(200)
    markReturned(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: OrderOptionalNoteDto,
        @Req() request: RequestWithAdmin,
    ): Promise<AdminOrder<Date>> {
        return this.lifecycle.markReturned(id, actorOf(request), dto.note);
    }

    @Post(':id/deliver')
    @HttpCode(200)
    markDelivered(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: OrderOptionalNoteDto,
        @Req() request: RequestWithAdmin,
    ): Promise<AdminOrder<Date>> {
        return this.lifecycle.markDelivered(id, actorOf(request), dto.note);
    }

    @Post(':id/notes')
    @HttpCode(200)
    addNote(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: OrderNoteDto,
        @Req() request: RequestWithAdmin,
    ): Promise<AdminOrder<Date>> {
        return this.lifecycle.addNote(id, actorOf(request), dto.note);
    }

    /** Retry after the carrier refused the parcel (or it was cancelled there). */
    @Post(':id/ship')
    @HttpCode(200)
    ship(@Param('id', ParseUUIDPipe) id: string, @Req() request: RequestWithAdmin): Promise<AdminOrder<Date>> {
        return this.lifecycle.sendToCarrier(id, actorOf(request));
    }

    @Post(':id/refresh')
    @HttpCode(200)
    refresh(@Param('id', ParseUUIDPipe) id: string, @Req() request: RequestWithAdmin): Promise<AdminOrder<Date>> {
        return this.lifecycle.refreshShipment(id, actorOf(request));
    }

    /**
     * Carrier label, ready to print in the browser: the PDF itself, or a
     * redirect when the carrier hosts the label (the shipping service answers
     * `{ url }` then).
     */
    @Get(':id/label')
    async label(@Param('id', ParseUUIDPipe) id: string, @Res() response: Response): Promise<void> {
        const label = await this.lifecycle.label(id);
        if (label.contentType.includes('application/json')) {
            const hosted = (JSON.parse(label.body.toString('utf8')) as { url?: unknown }).url;
            if (typeof hosted === 'string' && /^https:\/\//i.test(hosted)) {
                response.redirect(302, hosted);
                return;
            }
        }
        response.setHeader('Content-Type', label.contentType);
        if (label.contentType.includes('pdf')) {
            response.setHeader('Content-Disposition', `inline; filename="label-${id}.pdf"`);
        }
        response.send(label.body);
    }
}
