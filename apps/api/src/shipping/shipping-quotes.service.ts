import { BadRequestException, Injectable } from '@nestjs/common';
import type {
    OrderShippingPayload,
    ParcelDimensions,
    ShippingQuote,
    ShippingQuoteRequest,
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

@Injectable()
export class ShippingQuotesService {
    constructor(private readonly shipping: ShippingClient) { }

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
