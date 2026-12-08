import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Post,
    Put,
    UseGuards,
} from '@nestjs/common';
import { MANAGER_ROLES, type PublicOffer } from '@repo/types';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { OfferDto } from './dto/offer.dto.js';
import { OffersService, type PublicOfferWithDates } from './offers.service.js';

@Controller({ path: 'admin/offers', version: '1' })
@UseGuards(AdminGuard)
@Roles(...MANAGER_ROLES)
export class OffersController {
    constructor(private readonly offers: OffersService) { }

    @Get()
    findAll(): Promise<PublicOfferWithDates[]> {
        return this.offers.findAll();
    }

    @Get(':id')
    findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PublicOffer<Date>> {
        return this.offers.findOne(id);
    }

    @Post()
    @Roles(...MANAGER_ROLES)
    create(@Body() dto: OfferDto): Promise<PublicOffer<Date>> {
        return this.offers.create(dto);
    }

    @Put(':id')
    @Roles(...MANAGER_ROLES)
    update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: OfferDto): Promise<PublicOffer<Date>> {
        return this.offers.update(id, dto);
    }

    @Delete(':id')
    @Roles(...MANAGER_ROLES)
    @HttpCode(204)
    async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
        await this.offers.remove(id);
    }
}
