import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  SHIPMENT_PAYMENT_STATUSES,
  TERMINAL_SHIPMENT_STATUSES,
  type PublicShipment,
  type ShipmentPaymentStatus,
} from '@repo/types';
import { In, Not, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm';
import { CarriersService } from '../carriers/carriers.service.js';
import { CarrierNotSupportedError } from '../providers/carrier-errors.js';
import { GeographyService } from '../geography/geography.service.js';
import type {
  ProviderLabel,
  ProviderPaymentUpdate,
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
    const result = await this.recordEvent(shipment, {
      status: 'CANCELLED',
      rawStatus: 'cancelled',
      occurredAt: new Date(),
      source: 'MANUAL',
      dedupeKey: 'manual-cancel',
    });
    if (result.statusChanged) this.notify(shipment);
    return this.get(id);
  }

  async label(id: string): Promise<ProviderLabel> {
    const shipment = await this.findOrFail(id);
    if (!shipment.trackingNumber) throw new ConflictException('Shipment has no tracking number yet');
    if (shipment.labelUrl) return { kind: 'url', url: shipment.labelUrl };
    const { provider } = await this.carriers.connect(shipment.carrierCode, { requireEnabled: false });
    return provider.getLabel(shipment.trackingNumber);
  }

  /**
   * Pulls the full history from the carrier, then the parcel snapshot
   * (payment status, fee, label) when the carrier offers one. Used by the
   * poller for carriers without webhooks and by the "refresh" button.
   */
  async refresh(id: string): Promise<PublicShipment<Date>> {
    const shipment = await this.findOrFail(id);
    if (!shipment.trackingNumber) throw new ConflictException('Shipment has no tracking number yet');
    const { provider } = await this.carriers.connect(shipment.carrierCode, { requireEnabled: false });
    const updates = await provider.getTracking(shipment.trackingNumber);
    await this.applyUpdates(provider, updates, 'POLL');

    let snapshot: Awaited<ReturnType<ShippingProvider['getParcel']>> | null = null;
    try {
      snapshot = await provider.getParcel(shipment.trackingNumber);
    } catch (error) {
      if (!(error instanceof CarrierNotSupportedError)) throw error;
    }
    if (snapshot) {
      const fresh = await this.findOrFail(id);
      let changed = false;
      if (snapshot.rawPaymentStatus) {
        const payment = provider.mapPayment(snapshot.rawPaymentStatus);
        if (payment && (await this.setPayment(fresh, payment, snapshot.rawPaymentStatus))) changed = true;
      }
      const patch: { quotedFee?: number; labelUrl?: string } = {};
      if (snapshot.fee !== undefined && snapshot.fee !== null && snapshot.fee !== fresh.quotedFee) {
        patch.quotedFee = snapshot.fee;
      }
      if (snapshot.labelUrl && snapshot.labelUrl !== fresh.labelUrl) patch.labelUrl = snapshot.labelUrl;
      if (Object.keys(patch).length > 0) {
        await this.shipments.update({ id }, patch);
        Object.assign(fresh, patch);
        changed = true;
      }
      if (changed) this.notify(fresh);
    }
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
    const shipments = await this.findByTracking(
      carrierCode,
      updates.map((update) => update.trackingNumber),
    );

    let stored = 0;
    const changed = new Set<Shipment>();
    for (const update of updates) {
      const shipment = shipments.get(update.trackingNumber);
      if (!shipment) {
        this.logger.warn(`${carrierCode}: update for unknown parcel ${update.trackingNumber}`);
        continue;
      }
      const result = await this.recordEvent(shipment, {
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
      if (result.inserted) stored += 1;
      if (result.statusChanged) changed.add(shipment);

      // Some carriers encode payment in the status itself (Ecotrack).
      const payment = provider.mapPayment(update.rawStatus);
      if (payment && (await this.setPayment(shipment, payment, update.rawStatus))) {
        changed.add(shipment);
      }
    }
    for (const shipment of changed) this.notify(shipment);
    return stored;
  }

  /** Payment updates (e.g. Yalidine `parcel_payment_updated` webhooks). */
  async applyPayments(provider: ShippingProvider, payments: ProviderPaymentUpdate[]): Promise<number> {
    const carrierCode = provider.definition.code;
    const shipments = await this.findByTracking(
      carrierCode,
      payments.map((payment) => payment.trackingNumber),
    );
    let applied = 0;
    for (const payment of payments) {
      const shipment = shipments.get(payment.trackingNumber);
      const status = provider.mapPayment(payment.rawPaymentStatus);
      if (!shipment || !status) continue;
      if (await this.setPayment(shipment, status, payment.rawPaymentStatus)) {
        applied += 1;
        this.notify(shipment);
      }
    }
    return applied;
  }

  private async findByTracking(
    carrierCode: string,
    trackingNumbers: string[],
  ): Promise<Map<string, Shipment>> {
    const unique = [...new Set(trackingNumbers)];
    if (unique.length === 0) return new Map();
    const rows = await this.shipments.find({ where: { carrierCode, trackingNumber: In(unique) } });
    return new Map(rows.map((shipment) => [shipment.trackingNumber as string, shipment]));
  }

  /** Payment only moves forward (UNPAID -> COLLECTED -> PAID). */
  private async setPayment(
    shipment: Shipment,
    status: ShipmentPaymentStatus,
    raw: string,
  ): Promise<boolean> {
    const rank = (value: ShipmentPaymentStatus) => SHIPMENT_PAYMENT_STATUSES.indexOf(value);
    if (rank(status) < rank(shipment.paymentStatus)) return false;
    if (status === shipment.paymentStatus && raw === shipment.rawPaymentStatus) return false;
    shipment.paymentStatus = status;
    shipment.rawPaymentStatus = raw;
    await this.shipments.update(
      { id: shipment.id },
      { paymentStatus: status, rawPaymentStatus: raw },
    );
    return true;
  }

  /** Tells the API about the shipment's current state. */
  private notify(shipment: Shipment): void {
    this.notifier.publish({
      shipmentId: shipment.id,
      orderId: shipment.orderId,
      orderNumber: shipment.orderNumber,
      carrierCode: shipment.carrierCode,
      trackingNumber: shipment.trackingNumber,
      status: shipment.status,
      rawStatus: shipment.rawStatus ?? '',
      paymentStatus: shipment.paymentStatus,
      rawPaymentStatus: shipment.rawPaymentStatus,
      deliveryFee: shipment.quotedFee,
      message: shipment.lastMessage,
      occurredAt: (shipment.lastStatusAt ?? new Date()).toISOString(),
    });
  }

  private async recordEvent(
    shipment: Shipment,
    event: Pick<ShipmentEvent, 'status' | 'rawStatus' | 'occurredAt' | 'source' | 'dedupeKey'> &
      Partial<Pick<ShipmentEvent, 'message' | 'location' | 'raw'>>,
  ): Promise<{ inserted: boolean; statusChanged: boolean }> {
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
    if (!inserted) return { inserted, statusChanged: false };

    // Unmapped carrier statuses stay in the history but never replace a known one.
    if (event.status === 'UNKNOWN' && shipment.status !== 'PENDING') {
      return { inserted, statusChanged: false };
    }

    if (!shipment.lastStatusAt || event.occurredAt >= shipment.lastStatusAt) {
      shipment.status = event.status;
      shipment.rawStatus = event.rawStatus;
      shipment.lastStatusAt = event.occurredAt;
      shipment.lastMessage = event.message ?? null;
      await this.shipments.update(
        { id: shipment.id },
        {
          status: event.status,
          rawStatus: event.rawStatus,
          lastStatusAt: event.occurredAt,
          lastMessage: shipment.lastMessage,
        },
      );
      return { inserted, statusChanged: true };
    }
    return { inserted, statusChanged: false };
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
    paymentStatus: shipment.paymentStatus,
    rawPaymentStatus: shipment.rawPaymentStatus,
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
