import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import type { PublicOffer } from '@repo/types';
import { OffersService, type PublicOfferWithDates } from './offers.service.js';
import { PublicCache } from '../common/public-cache.js';

@Controller({ path: 'offers', version: '1' })
export class PublicOffersController {
    constructor(private readonly offers: OffersService) { }

    @Get('active')
    @PublicCache(30)
    active(): Promise<PublicOfferWithDates[]> {
        return this.offers.findActive();
    }

    @Get(':id')
    @PublicCache(30)
    findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PublicOffer<Date>> {
        return this.offers.findOne(id);
    }
}
