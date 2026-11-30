import { BadRequestException } from '@nestjs/common';
import type { ShippingQuoteResponse } from '@repo/types';
import type { ShippingClient } from './shipping.client.js';
import { ShippingQuotesService } from './shipping-quotes.service.js';

const RESPONSE: ShippingQuoteResponse = {
    quotes: [
        {
            carrierCode: 'anderson',
            carrierName: 'Anderson Express',
            deliveryType: 'HOME',
            price: 700,
            currency: 'DZD',
            estimatedDays: null,
            stopDesks: [],
        },
        {
            carrierCode: 'anderson',
            carrierName: 'Anderson Express',
            deliveryType: 'STOP_DESK',
            price: 450,
            currency: 'DZD',
            estimatedDays: null,
            stopDesks: [{ id: '5|Batna|05 - Station Batna', name: ' 05 - Station Batna ', address: null, communeCode: '0501' }],
        },
    ],
    errors: [],
};

function setup(response: ShippingQuoteResponse = RESPONSE) {
    const post = vi.fn(async () => response);
    return { service: new ShippingQuotesService({ post } as unknown as ShippingClient), post };
}

const destination = { wilayaCode: '05', communeCode: '0519' };

describe('ShippingQuotesService.price', () => {
    it('asks only the chosen carrier and returns its current price', async () => {
        const { service, post } = setup();
        const priced = await service.price(destination, { carrierCode: 'anderson', deliveryType: 'HOME' });
        expect(post).toHaveBeenCalledWith('quotes', { ...destination, carrierCodes: ['anderson'] });
        expect(priced).toEqual({
            carrierCode: 'anderson',
            carrierName: 'Anderson Express',
            deliveryType: 'HOME',
            price: 700,
            stopDeskId: null,
            stopDeskName: null,
        });
    });

    it('accepts only an offered agency for stop-desk', async () => {
        const { service } = setup();
        const priced = await service.price(destination, {
            carrierCode: 'anderson',
            deliveryType: 'STOP_DESK',
            stopDeskId: '5|Batna|05 - Station Batna',
        });
        expect(priced).toMatchObject({ price: 450, stopDeskName: '05 - Station Batna' });

        await expect(
            service.price(destination, { carrierCode: 'anderson', deliveryType: 'STOP_DESK', stopDeskId: 'made-up' }),
        ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('explains why a carrier is unavailable', async () => {
        const { service } = setup({
            quotes: [],
            errors: [{ carrierCode: 'yalidine', message: 'Carrier "yalidine" does not deliver to commune 1202' }],
        });
        await expect(
            service.price(destination, { carrierCode: 'yalidine', deliveryType: 'HOME' }),
        ).rejects.toThrow('does not deliver');
    });
});
