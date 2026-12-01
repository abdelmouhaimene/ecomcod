import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm';
import { CarriersService } from '../carriers/carriers.service.js';
import type { WebhookRequest } from '../providers/shipping-provider.js';
import { ShipmentsService } from '../shipments/shipments.service.js';
import { WebhookDelivery, type WebhookDeliveryResult } from './entities/webhook-delivery.entity.js';

/** Headers worth keeping in the delivery log; never auth headers. */
const LOGGED_HEADERS = ['content-type', 'user-agent', 'x-forwarded-for'];
const SIGNATURE_HEADER = /signature|hmac/i;

export interface WebhookReply {
  status: number;
  body: unknown;
}

/**
 * Entry point for every carrier webhook. The URL carries the carrier code and
 * the account's secret token; the adapter then parses the carrier's payload
 * into status updates, which are applied idempotently.
 */
@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    @InjectRepository(WebhookDelivery)
    private readonly deliveries: Repository<WebhookDelivery>,
    private readonly carriers: CarriersService,
    private readonly shipments: ShipmentsService,
  ) {}

  async handle(carrierCode: string, token: string, request: WebhookRequest): Promise<WebhookReply> {
    const connection = await this.carriers.connectByWebhookToken(carrierCode, token);
    if (!connection) {
      await this.log(carrierCode, request, 'REJECTED', 0, 'Invalid webhook token');
      // Same answer as an unknown route: do not confirm the carrier exists.
      throw new NotFoundException();
    }

    try {
      const result = await connection.provider.handleWebhook(request);
      const applied =
        (await this.shipments.applyUpdates(connection.provider, result.updates, 'WEBHOOK')) +
        (await this.shipments.applyPayments(connection.provider, result.payments ?? []));
      await this.log(carrierCode, request, 'PROCESSED', applied, null);
      return result.reply ?? { status: 200, body: { received: true } };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Webhook ${carrierCode} failed: ${message}`);
      await this.log(carrierCode, request, 'FAILED', 0, message);
      // Non-2xx so the carrier retries later.
      throw error;
    }
  }

  private async log(
    carrierCode: string,
    request: WebhookRequest,
    result: WebhookDeliveryResult,
    updatesApplied: number,
    error: string | null,
  ): Promise<void> {
    const headers: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(request.headers)) {
      if (LOGGED_HEADERS.includes(name) || SIGNATURE_HEADER.test(name)) headers[name] = value;
    }
    try {
      await this.deliveries.insert({
        carrierCode,
        method: request.method,
        headers,
        query: request.query,
        body: request.body ?? null,
        result,
        updatesApplied,
        error,
      } as QueryDeepPartialEntity<WebhookDelivery>);
    } catch (logError) {
      // Logging must never make a webhook fail.
      this.logger.warn(`Could not log webhook: ${String(logError)}`);
    }
  }
}
