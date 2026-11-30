import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { TERMINAL_SHIPMENT_STATUSES, type PublicShipment } from '@repo/types';
import { In, Not, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm';
import { CarriersService } from '../carriers/carriers.service.js';
import { GeographyService } from '../geography/geography.service.js';
import type {
  ProviderLabel,
  ProviderShipmentRequest,
  ProviderStatusUpdate,
  ShippingProvider,
} from '../providers/shipping-provider.js';
import type { CreateShipmentDto } from './dto/create-shipment.dto.js';
import { ShipmentEvent, type ShipmentEventSource } from './entities/shipment-event.entity.js';
import { Shipment } from './entities/shipment.entity.js';
import { ShipmentEventsNotifier } from './shipment-events.notifier.js';

@Injectable()
export class ShipmentsService {
  private readonly logger = new Logger(ShipmentsService.name);

  constructor(
    @InjectRepository(Shipment)
    private readonly shipments: Repository<Shipment>,
    @InjectRepository(ShipmentEvent)
    private readonly events: Repository<ShipmentEvent>,
    private readonly carriers: CarriersService,
    private readonly geography: GeographyService,
    private readonly notifier: ShipmentEventsNotifier,
  ) {}

  /**
   * Saves the shipment then registers it at the carrier. If the carrier call
   * fails the row stays PENDING with `lastError`, and `submit` retries it.
   */
  async create(dto: CreateShipmentDto): Promise<PublicShipment<Date>> {
    this.geography.assertCommuneInWilaya(dto.communeCode, dto.wilayaCode);
    if (dto.deliveryType === 'STOP_DESK' && !dto.stopDeskId) {
      throw new BadRequestException('stopDeskId is required for stop-desk delivery');
    }

    const active = await this.shipments.findOne({
      where: { orderId: dto.orderId, status: Not(In([...TERMINAL_SHIPMENT_STATUSES])) },
    });
    if (active) {
      throw new ConflictException(`Order ${dto.orderNumber} already has an active shipment`);
    }

    // Validates the carrier is enabled before anything is saved.
    await this.carriers.connect(dto.carrierCode);

    const shipment = await this.shipments.save(
      this.shipments.create({
        orderId: dto.orderId,
        orderNumber: dto.orderNumber,
        carrierCode: dto.carrierCode,
        deliveryType: dto.deliveryType,
        wilayaCode: dto.wilayaCode,
        communeCode: dto.communeCode,
        stopDeskId: dto.deliveryType === 'STOP_DESK' ? (dto.stopDeskId ?? null) : null,
        recipient: {
          firstName: dto.recipient.firstName.trim(),
          lastName: dto.recipient.lastName.trim(),
          phone: dto.recipient.phone,
          phone2: dto.recipient.phone2 ?? null,
        },
        codAmount: dto.codAmount,
        status: 'PENDING',
        requestPayload: {
          declaredValue: dto.declaredValue ?? null,
          freeShipping: dto.freeShipping ?? false,
          productsDescription: dto.productsDescription,
          parcel: dto.parcel ?? null,
          notes: dto.notes ?? null,
        },
      }),
    );

    return this.submit(shipment.id);
  }

  /** (Re)sends a PENDING shipment to its carrier. */
  async submit(id: string): Promise<PublicShipment<Date>> {
    const shipment = await this.findOrFail(id);
    if (shipment.status !== 'PENDING' || shipment.trackingNumber) {
      throw new ConflictException('Shipment was already sent to the carrier');
    }
    const { account, provider } = await this.carriers.connect(shipment.carrierCode);
    const extra = (shipment.requestPayload ?? {}) as {
      declaredValue?: number | null;
      freeShipping?: boolean;
      productsDescription?: string;
      parcel?: ProviderShipmentRequest['parcel'] | null;
      notes?: string | null;
    };

    try {
      const destination = await this.geography.resolveDestination(
        shipment.carrierCode,
        shipment.communeCode,
      );
      const origin = await this.geography.resolveWilaya(
        shipment.carrierCode,
        account.settings.originWilayaCode ?? '',
      );
      const stopDesk = shipment.stopDeskId
        ? await this.geography.resolveStopDesk(shipment.carrierCode, shipment.stopDeskId)
        : null;

      const request: ProviderShipmentRequest = {
        reference: shipment.orderNumber,
        recipient: shipment.recipient,
        origin: { wilaya: origin },
        destination: { wilaya: destination.wilaya, commune: destination.commune },
        deliveryType: shipment.deliveryType,
        stopDesk,
        codAmount: shipment.codAmount,
        declaredValue: extra.declaredValue ?? undefined,
        freeShipping: extra.freeShipping ?? false,
        productsDescription: extra.productsDescription ?? shipment.orderNumber,
        parcel: extra.parcel ?? undefined,
        notes: extra.notes ?? null,
      };

      const result = await provider.createShipment(request);
      shipment.trackingNumber = result.trackingNumber;
      shipment.externalId = result.externalId ?? null;
      shipment.labelUrl = result.labelUrl ?? null;
      shipment.quotedFee = result.fee ?? null;
      shipment.carrierResponse = result.raw ?? null;
      shipment.lastError = null;
      await this.shipments.save(shipment);

      await this.applyUpdates(
        provider,
        [
          {
            trackingNumber: result.trackingNumber,
            rawStatus: result.rawStatus ?? 'created',
            occurredAt: new Date(),
            eventId: 'create',
          },
        ],
        'CREATE',
        // A fresh parcel is READY even when the carrier sends no status.
        result.rawStatus ? undefined : 'READY',
      );
    } catch (error) {
      shipment.lastError = error instanceof Error ? error.message : String(error);
      await this.shipments.save(shipment);
      throw error;
    }

    return this.get(id);
  }

  async get(id: string): Promise<PublicShipment<Date>> {
    const shipment = await this.shipments.findOne({
      where: { id },
      relations: { events: true },
      order: { events: { occurredAt: 'ASC' } },
    });
    if (!shipment) throw new NotFoundException('Shipment not found');
    return toPublic(shipment);
  }

  async listByOrder(orderId: string): Promise<PublicShipment<Date>[]> {
    const rows = await this.shipments.find({
      where: { orderId },
      relations: { events: true },
      order: { createdAt: 'DESC', events: { occurredAt: 'ASC' } },
    });
    return rows.map(toPublic);
  }

  async cancel(id: string): Promise<PublicShipment<Date>> {
    const shipment = await this.findOrFail(id);
    if (TERMINAL_SHIPMENT_STATUSES.includes(shipment.status)) {
      throw new ConflictException(`Shipment is already ${shipment.status}`);
    }
    if (shipment.trackingNumber) {
      const { provider } = await this.carriers.connect(shipment.carrierCode, {
        requireEnabled: false,
      });
      await provider.cancelShipment(shipment.trackingNumber);
    }
    await this.recordEvent(shipment, {
      status: 'CANCELLED',
      rawStatus: 'cancelled',
      occurredAt: new Date(),
      source: 'MANUAL',
      dedupeKey: 'manual-cancel',
    });
    return this.get(id);
  }

  async label(id: string): Promise<ProviderLabel> {
    const shipment = await this.findOrFail(id);
    if (!shipment.trackingNumber) throw new ConflictException('Shipment has no tracking number yet');
    if (shipment.labelUrl) return { kind: 'url', url: shipment.labelUrl };
    const { provider } = await this.carriers.connect(shipment.carrierCode, { requireEnabled: false });
    return provider.getLabel(shipment.trackingNumber);
  }

  /** Pulls the full history from the carrier (for carriers without webhooks). */
  async refresh(id: string): Promise<PublicShipment<Date>> {
    const shipment = await this.findOrFail(id);
    if (!shipment.trackingNumber) throw new ConflictException('Shipment has no tracking number yet');
    const { provider } = await this.carriers.connect(shipment.carrierCode, { requireEnabled: false });
    const updates = await provider.getTracking(shipment.trackingNumber);
    await this.applyUpdates(provider, updates, 'POLL');
    return this.get(id);
  }

  /**
   * Stores carrier status updates idempotently and moves each shipment to
   * its most recent status. Unknown tracking numbers are ignored (a carrier
   * account can also hold parcels created outside this app).
   * Returns the number of new events stored.
   */
  async applyUpdates(
    provider: ShippingProvider,
    updates: ProviderStatusUpdate[],
    source: ShipmentEventSource,
    statusOverride?: PublicShipment['status'],
  ): Promise<number> {
    const carrierCode = provider.definition.code;
    const trackingNumbers = [...new Set(updates.map((update) => update.trackingNumber))];
    if (trackingNumbers.length === 0) return 0;

    const shipments = await this.shipments.find({
      where: { carrierCode, trackingNumber: In(trackingNumbers) },
    });
    const byTracking = new Map(shipments.map((shipment) => [shipment.trackingNumber, shipment]));

    let stored = 0;
    for (const update of updates) {
      const shipment = byTracking.get(update.trackingNumber);
      if (!shipment) {
        this.logger.warn(`${carrierCode}: update for unknown parcel ${update.trackingNumber}`);
        continue;
      }
      const inserted = await this.recordEvent(shipment, {
        status: statusOverride ?? provider.mapStatus(update.rawStatus),
        rawStatus: update.rawStatus,
        message: update.message ?? null,
        location: update.location ?? null,
        occurredAt: update.occurredAt,
        source,
        dedupeKey:
          update.eventId ?? `${update.rawStatus}|${update.occurredAt.toISOString()}`.slice(0, 200),
        raw: update.raw ?? null,
      });
      if (inserted) stored += 1;
    }
    return stored;
  }

  private async recordEvent(
    shipment: Shipment,
    event: Pick<ShipmentEvent, 'status' | 'rawStatus' | 'occurredAt' | 'source' | 'dedupeKey'> &
      Partial<Pick<ShipmentEvent, 'message' | 'location' | 'raw'>>,
  ): Promise<boolean> {
    const result = await this.events
      .createQueryBuilder()
      .insert()
      .into(ShipmentEvent)
      .values({
        shipmentId: shipment.id,
        message: null,
        location: null,
        raw: null,
        ...event,
      } as QueryDeepPartialEntity<ShipmentEvent>)
      .orIgnore()
      .execute();
    const inserted = Array.isArray(result.raw) && result.raw.length > 0;
    if (!inserted) return false;

    // Unmapped carrier statuses stay in the history but never replace a known one.
    if (event.status === 'UNKNOWN' && shipment.status !== 'PENDING') return true;

    if (!shipment.lastStatusAt || event.occurredAt >= shipment.lastStatusAt) {
      shipment.status = event.status;
      shipment.rawStatus = event.rawStatus;
      shipment.lastStatusAt = event.occurredAt;
      await this.shipments.update(
        { id: shipment.id },
        { status: event.status, rawStatus: event.rawStatus, lastStatusAt: event.occurredAt },
      );
      this.notifier.publish({
        shipmentId: shipment.id,
        orderId: shipment.orderId,
        orderNumber: shipment.orderNumber,
        carrierCode: shipment.carrierCode,
        trackingNumber: shipment.trackingNumber,
        status: event.status,
        rawStatus: event.rawStatus,
        occurredAt: event.occurredAt.toISOString(),
      });
    }
    return true;
  }

  private async findOrFail(id: string): Promise<Shipment> {
    const shipment = await this.shipments.findOne({ where: { id } });
    if (!shipment) throw new NotFoundException('Shipment not found');
    return shipment;
  }
}

function toPublic(shipment: Shipment): PublicShipment<Date> {
  return {
    id: shipment.id,
    orderId: shipment.orderId,
    orderNumber: shipment.orderNumber,
    carrierCode: shipment.carrierCode,
    deliveryType: shipment.deliveryType,
    trackingNumber: shipment.trackingNumber,
    status: shipment.status,
    rawStatus: shipment.rawStatus,
    wilayaCode: shipment.wilayaCode,
    communeCode: shipment.communeCode,
    stopDeskId: shipment.stopDeskId,
    codAmount: shipment.codAmount,
    quotedFee: shipment.quotedFee,
    labelUrl: shipment.labelUrl,
    lastError: shipment.lastError,
    events: (shipment.events ?? []).map((event) => ({
      status: event.status,
      rawStatus: event.rawStatus,
      message: event.message,
      location: event.location,
      occurredAt: event.occurredAt,
    })),
    createdAt: shipment.createdAt,
    updatedAt: shipment.updatedAt,
  };
}
