import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ShipmentStatusEvent } from '@repo/types';
import { INTERNAL_API_KEY_HEADER } from '../common/guards/internal-api-key.guard.js';

/**
 * Tells the API when a shipment changes status, so orders can follow
 * (order statuses are not wired yet; the API only records the event today).
 *
 * Disabled when `API_EVENTS_URL` is empty. Delivery is best-effort: a failure
 * is logged, never thrown, and the API can always re-read the shipment.
 */
@Injectable()
export class ShipmentEventsNotifier {
  private readonly logger = new Logger(ShipmentEventsNotifier.name);
  private readonly url: string;
  private readonly apiKey: string;

  constructor(config: ConfigService) {
    this.url = config.get<string>('API_EVENTS_URL')?.trim() ?? '';
    this.apiKey = config.get<string>('INTERNAL_API_KEY') ?? '';
  }

  get enabled(): boolean {
    return this.url.length > 0;
  }

  publish(event: ShipmentStatusEvent): void {
    if (!this.enabled) return;
    void this.send(event);
  }

  private async send(event: ShipmentStatusEvent): Promise<void> {
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [INTERNAL_API_KEY_HEADER]: this.apiKey },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        this.logger.warn(`API refused shipment event (${response.status}) for ${event.shipmentId}`);
      }
    } catch (error) {
      this.logger.warn(`Could not notify API for ${event.shipmentId}: ${String(error)}`);
    }
  }
}
