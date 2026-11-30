import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Admin } from '../admins/entities/admin.entity.js';
import { AdminsService } from '../admins/admins.service.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { SessionModule } from '../auth/shared/session.module.js';
import { AdminShippingController } from './admin-shipping.controller.js';
import { InternalShippingEventsController, ShippingServiceGuard } from './internal-shipping-events.controller.js';
import { PublicShippingController } from './public-shipping.controller.js';
import { ShippingClient } from './shipping.client.js';
import { ShippingQuotesService } from './shipping-quotes.service.js';
import { ParcelService } from './parcel.service.js';
import { Product } from '../products/entities/product.entity.js';
import { ProductSku } from '../products/entities/product-sku.entity.js';

/** Bridge between the API and the internal shipping service (apps/shipping). */
@Module({
    imports: [TypeOrmModule.forFeature([Admin, Product, ProductSku]), forwardRef(() => SessionModule)],
    controllers: [AdminShippingController, InternalShippingEventsController, PublicShippingController],
    providers: [ShippingClient, ShippingQuotesService, ParcelService, ShippingServiceGuard, AdminsService, AdminGuard],
    exports: [ShippingClient, ShippingQuotesService, ParcelService],
})
export class ShippingModule { }
