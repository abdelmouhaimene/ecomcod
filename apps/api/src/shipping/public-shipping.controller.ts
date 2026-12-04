import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import type { ShippingQuoteRequest, ShippingQuoteResponse } from '@repo/types';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsUUID, Matches, Max, Min, ValidateNested } from 'class-validator';
import { ParcelService } from './parcel.service.js';
import { ShippingQuotesService } from './shipping-quotes.service.js';
import { RateLimit } from '../common/rate-limit.js';

class BagItemDto {
    @IsUUID()
    skuId: string;

    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(1000)
    quantity: number;
}

class CheckoutQuoteDto implements Pick<ShippingQuoteRequest, 'wilayaCode' | 'communeCode'> {
    @Matches(/^\d{2}$/, { message: 'wilayaCode must be a two-digit code' })
    wilayaCode: string;

    @Matches(/^\d{4}$/, { message: 'communeCode must be a four-digit code' })
    communeCode: string;

    /** Bag contents (every unit, free ones included) so weight fees apply. */
    @IsOptional()
    @IsArray()
    @ArrayMaxSize(100)
    @ValidateNested({ each: true })
    @Type(() => BagItemDto)
    items?: BagItemDto[];
}

/**
 * Storefront checkout: delivery options and prices of every enabled carrier
 * for a commune. Carrier prices are cached by the shipping service, so this
 * does not spend carrier quota on every page view.
 */
@Controller({ path: 'shipping', version: '1' })
export class PublicShippingController {
    constructor(
        private readonly quotes: ShippingQuotesService,
        private readonly parcels: ParcelService,
    ) { }

    @Post('quotes')
    @RateLimit({ limit: 60, windowS: 60 })
    @HttpCode(200)
    async quote(@Body() dto: CheckoutQuoteDto): Promise<ShippingQuoteResponse> {
        const parcel = dto.items?.length ? await this.parcels.forSkus(dto.items) : undefined;
        return this.quotes.quote({
            wilayaCode: dto.wilayaCode,
            communeCode: dto.communeCode,
            ...(parcel ? { parcel } : {}),
        });
    }
}
