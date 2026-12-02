import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Admin } from '../admins/entities/admin.entity.js';
import { AdminsService } from '../admins/admins.service.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { SessionModule } from '../auth/shared/session.module.js';
import { Offer } from '../offers/entities/offer.entity.js';
import { ProductSku } from '../products/entities/product-sku.entity.js';
import { Product } from '../products/entities/product.entity.js';
import { ShippingModule } from '../shipping/shipping.module.js';
import { TrackingModule } from '../tracking/tracking.module.js';
import { UsersModule } from '../users/users.module.js';
import { StockMovement } from '../stock/entities/stock-movement.entity.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { OrderEvent } from './entities/order-event.entity.js';
import { InternalShippingEventsController } from './internal-shipping-events.controller.js';
import { OrderEventsService } from './order-events.service.js';
import { OrderLifecycleService } from './order-lifecycle.service.js';
import { OrderStockService } from './order-stock.service.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { PosController } from './pos.controller.js';
import { OrderItem } from './entities/order-item.entity.js';
import { Order } from './entities/order.entity.js';

@Module({
    imports: [
        TypeOrmModule.forFeature([Order, OrderItem, OrderEvent, Offer, ProductSku, Product, StockMovement, Admin]),
        forwardRef(() => SessionModule),
        ShippingModule,
        TrackingModule,
        // SessionGuard (customer routes) needs UsersService.
        forwardRef(() => UsersModule),
    ],
    controllers: [OrdersController, PosController, AdminOrdersController, InternalShippingEventsController],
    providers: [OrdersService, OrderStockService, OrderEventsService, OrderLifecycleService, AdminsService, AdminGuard],
    exports: [OrdersService, OrderLifecycleService],
})
export class OrdersModule {}
