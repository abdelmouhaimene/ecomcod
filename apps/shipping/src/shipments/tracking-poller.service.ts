import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { TERMINAL_SHIPMENT_STATUSES } from '@repo/types';
import { In, IsNull, LessThan, Not, Or, Repository } from 'typeorm';
import { ProviderRegistry } from '../providers/provider-registry.service.js';
import { Shipment } from './entities/shipment.entity.js';
import { ShipmentsService } from './shipments.service.js';

/** Shipments refreshed per round; keeps carrier quotas safe. */
const BATCH_SIZE = 50;

/** Webhook carriers are also polled, much less often, in case a webhook was lost. */
const WEBHOOK_BACKUP_FACTOR = 12;

/**
 * Carriers without webhooks (Ecotrack...) are polled: every
 * `TRACKING_POLL_INTERVAL_MINUTES` (0 disables), open shipments not updated
 * for one interval are refreshed from the carrier. Shipments of webhook
 * carriers (Yalidine, ZR...) are refreshed only after 12 intervals without
 * news (6 hours by default), as a safety net for missed webhooks.
 */
@Injectable()
export class TrackingPoller implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(TrackingPoller.name);
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    config: ConfigService,
    private readonly registry: ProviderRegistry,
    private readonly shipmentsService: ShipmentsService,
    @InjectRepository(Shipment)
    private readonly shipments: Repository<Shipment>,
  ) {
    this.intervalMs = (config.get<number>('TRACKING_POLL_INTERVAL_MINUTES') ?? 30) * 60_000;
  }

  onModuleInit(): void {
    if (this.intervalMs <= 0) return;
    this.timer = setInterval(() => void this.pollOnce(), this.intervalMs);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One polling round; returns the number of shipments refreshed. */
  async pollOnce(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const implemented = this.registry.catalog().filter((carrier) => carrier.implemented);
      const groups = [
        { codes: implemented.filter((c) => !c.capabilities.webhooks).map((c) => c.code), staleMs: this.intervalMs },
        {
          codes: implemented.filter((c) => c.capabilities.webhooks).map((c) => c.code),
          staleMs: this.intervalMs * WEBHOOK_BACKUP_FACTOR,
        },
      ].filter((group) => group.codes.length > 0);

      const due: Shipment[] = [];
      for (const group of groups) {
        due.push(
          ...(await this.shipments.find({
            where: {
              carrierCode: In(group.codes),
              trackingNumber: Not(IsNull()),
              status: Not(In([...TERMINAL_SHIPMENT_STATUSES])),
              updatedAt: Or(LessThan(new Date(Date.now() - group.staleMs)), IsNull()),
            },
            order: { updatedAt: 'ASC' },
            take: BATCH_SIZE - due.length,
          })),
        );
        if (due.length >= BATCH_SIZE) break;
      }

      let refreshed = 0;
      for (const shipment of due) {
        try {
          await this.shipmentsService.refresh(shipment.id);
          refreshed += 1;
        } catch (error) {
          this.logger.warn(`Refresh failed for ${shipment.trackingNumber}: ${String(error)}`);
        }
        // Touch so a failing shipment does not block the queue.
        await this.shipments.update({ id: shipment.id }, { updatedAt: new Date() });
      }
      if (refreshed > 0) this.logger.log(`Polled ${refreshed} shipment(s)`);
      return refreshed;
    } finally {
      this.running = false;
    }
  }
}
