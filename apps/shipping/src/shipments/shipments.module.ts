import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CarriersModule } from '../carriers/carriers.module.js';
import { GeographyModule } from '../geography/geography.module.js';
import { PendingApiEvent } from './entities/pending-api-event.entity.js';
import { ShipmentEvent } from './entities/shipment-event.entity.js';
import { Shipment } from './entities/shipment.entity.js';
import { ShipmentsController } from './shipments.controller.js';
import { ShipmentEventsNotifier } from './shipment-events.notifier.js';
import { ShipmentsService } from './shipments.service.js';
import { TrackingPoller } from './tracking-poller.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Shipment, ShipmentEvent, PendingApiEvent]), CarriersModule, GeographyModule],
  controllers: [ShipmentsController],
  providers: [ShipmentsService, ShipmentEventsNotifier, TrackingPoller],
  exports: [ShipmentsService],
})
export class ShipmentsModule {}
