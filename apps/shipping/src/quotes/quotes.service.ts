import { Injectable, Logger } from '@nestjs/common';
import type {
  ShippingQuote,
  ShippingQuoteError,
  ShippingQuoteRequest,
  ShippingQuoteResponse,
} from '@repo/types';
import { CarriersService, type CarrierConnection } from '../carriers/carriers.service.js';
import { GeographyService } from '../geography/geography.service.js';

/**
 * Prices every enabled carrier for one destination. Carriers are queried in
 * parallel and a failing carrier never hides the others.
 */
@Injectable()
export class QuotesService {
  private readonly logger = new Logger(QuotesService.name);

  constructor(
    private readonly carriers: CarriersService,
    private readonly geography: GeographyService,
  ) {}

  async quote(request: ShippingQuoteRequest): Promise<ShippingQuoteResponse> {
    this.geography.assertCommuneInWilaya(request.communeCode, request.wilayaCode);
    const connections = await this.carriers.connectEnabled(request.carrierCodes);
    const results = await Promise.allSettled(
      connections.map((connection) => this.quoteCarrier(connection, request)),
    );

    const quotes: ShippingQuote[] = [];
    const errors: ShippingQuoteError[] = [];
    results.forEach((result, index) => {
      const carrierCode = connections[index].account.carrierCode;
      if (result.status === 'fulfilled') {
        quotes.push(...result.value);
      } else {
        const message =
          result.reason instanceof Error ? result.reason.message : String(result.reason);
        this.logger.warn(`Quote failed for ${carrierCode}: ${message}`);
        errors.push({ carrierCode, message });
      }
    });
    quotes.sort((a, b) => a.price - b.price);
    return { quotes, errors };
  }

  private async quoteCarrier(
    { account, definition, provider }: CarrierConnection,
    request: ShippingQuoteRequest,
  ): Promise<ShippingQuote[]> {
    const code = account.carrierCode;
    const settings = account.settings;
    const destination = await this.geography.resolveDestination(code, request.communeCode);
    const origin = await this.geography.resolveWilaya(code, settings.originWilayaCode ?? '');

    const rates = await provider.getRates({
      origin: { wilaya: origin },
      destination: { wilaya: destination.wilaya, commune: destination.commune },
      parcel: request.parcel,
      declaredValue: request.declaredValue,
    });

    const quotes: ShippingQuote[] = [];
    for (const rate of rates) {
      const base = {
        carrierCode: code,
        carrierName: account.displayName ?? definition.name,
        price: rate.price,
        currency: 'DZD' as const,
        estimatedDays: rate.estimatedDays ?? null,
      };
      if (rate.deliveryType === 'HOME') {
        if (!settings.homeDeliveryEnabled || !definition.capabilities.homeDelivery) continue;
        if (!destination.location.homeAvailable) continue;
        quotes.push({ ...base, deliveryType: 'HOME', stopDesks: [] });
      } else {
        if (!settings.stopDeskEnabled || !definition.capabilities.stopDesk) continue;
        const stopDesks = await this.geography.stopDesks(code, request.communeCode);
        // A stop-desk price without any desk to pick is useless at checkout.
        if (stopDesks.length === 0) continue;
        quotes.push({ ...base, deliveryType: 'STOP_DESK', stopDesks });
      }
    }
    return quotes;
  }
}
