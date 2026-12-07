import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminsService } from '../admins/admins.service.js';
import { Admin } from '../admins/entities/admin.entity.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { AdsModule } from '../ads/ads.module.js';
import { SessionModule } from '../auth/shared/session.module.js';
import { OrderEvent } from '../orders/entities/order-event.entity.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { StockMovement } from '../stock/entities/stock-movement.entity.js';
import { StatisticsController } from './statistics.controller.js';
import { StatisticsService } from './statistics.service.js';

/** Business statistics read from orders, their history and stock costs. */
@Module({
    imports: [
        TypeOrmModule.forFeature([Order, OrderItem, OrderEvent, StockMovement, Admin]),
        forwardRef(() => SessionModule),
        AdsModule,
    ],
    controllers: [StatisticsController],
    providers: [StatisticsService, AdminsService, AdminGuard],
})
export class StatisticsModule { }
