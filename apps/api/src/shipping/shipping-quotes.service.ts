import { BadRequestException, Injectable } from '@nestjs/common';
import type {
    OrderShippingPayload,
    ParcelDimensions,
    ShippingQuote,
    ShippingQuoteRequest,
    ShippingGeoReference,
    ShippingQuoteResponse,
} from '@repo/types';
import { ShippingClient } from './shipping.client.js';

/** The delivery an order will pay for, as priced by the carrier right now. */
export interface PricedShipping {
    carrierCode: string;
    carrierName: string;
    deliveryType: OrderShippingPayload['deliveryType'];
    price: number;
    stopDeskId: string | null;
    stopDeskName: string | null;
}

/** Store geography changes only with a deploy; an hour in memory is plenty. */
const GEOGRAPHY_TTL_MS = 60 * 60 * 1000;

@Injectable()
export class ShippingQuotesService {
    private geography: { data: ShippingGeoReference; expiresAt: number } | null = null;

    constructor(private readonly shipping: ShippingClient) { }

    /**
     * Official names of a wilaya and commune, from their codes. Orders store
     * these instead of the names typed or sent by the browser, so the label
     * always matches the codes.
     */
    async placeNames(wilayaCode: string, communeCode: string): Promise<{ wilayaName: string; communeName: string }> {
        if (!this.geography || this.geography.expiresAt < Date.now()) {
            const data = await this.shipping.get<ShippingGeoReference>('geography/reference');
            this.geography = { data, expiresAt: Date.now() + GEOGRAPHY_TTL_MS };
        }
        const { wilayas, communes } = this.geography.data;
        const wilaya = wilayas.find((item) => item.code === wilayaCode);
        const commune = communes.find((item) => item.code === communeCode && item.wilaya_code === wilayaCode);
        if (!wilaya || !commune) {
            throw new BadRequestException('This commune does not belong to the selected wilaya.');
        }
        return { wilayaName: wilaya.name_fr, communeName: commune.name_fr };
    }

    quote(request: ShippingQuoteRequest): Promise<ShippingQuoteResponse> {
        return this.shipping.post<ShippingQuoteResponse>('quotes', request);
    }

    /**
     * Re-prices the customer's choice with the carrier. The client only says
     * which option it picked; the amount always comes from here.
     */
    async price(
        destination: { wilayaCode: string; communeCode: string },
        choice: OrderShippingPayload,
        parcel?: ParcelDimensions,
    ): Promise<PricedShipping> {
        const { quotes, errors } = await this.quote({
            wilayaCode: destination.wilayaCode,
            communeCode: destination.communeCode,
            carrierCodes: [choice.carrierCode],
            ...(parcel ? { parcel } : {}),
        });
        const quote: ShippingQuote | undefined = quotes.find(
            (item) => item.carrierCode === choice.carrierCode && item.deliveryType === choice.deliveryType,
        );
        if (!quote) {
            const reason = errors.find((error) => error.carrierCode === choice.carrierCode)?.message;
            throw new BadRequestException(
                reason
                    ? `This delivery option is unavailable: ${reason}`
                    : 'This delivery option is not available for the selected commune.',
            );
        }

        let stopDeskName: string | null = null;
        if (choice.deliveryType === 'STOP_DESK') {
            const desk = quote.stopDesks.find((item) => item.id === choice.stopDeskId);
            if (!desk) throw new BadRequestException('Choose one of the offered pickup agencies.');
            stopDeskName = desk.name.trim();
        }

        return {
            carrierCode: quote.carrierCode,
            carrierName: quote.carrierName,
            deliveryType: quote.deliveryType,
            price: quote.price,
            stopDeskId: choice.deliveryType === 'STOP_DESK' ? (choice.stopDeskId ?? null) : null,
            stopDeskName,
        };
    }
}
