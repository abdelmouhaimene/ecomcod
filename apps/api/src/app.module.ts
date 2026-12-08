import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RateLimitGuard } from './common/rate-limit.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { CacheModule } from './cache/cache.module.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { RedisModule } from './redis/redis.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { AdminsModule } from './admins/admins.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { FamiliesModule } from './families/families.module.js';
import { ProductsModule } from './products/products.module.js';
import { StockModule } from './stock/stock.module.js';
import { OffersModule } from './offers/offers.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { CommentsModule } from './comments/comments.module.js';
import { FaqModule } from './faq/faq.module.js';
import { GalleryModule } from './gallery/gallery.module.js';
import { PolicyModule } from './policy/policy.module.js';
import { StoreModule } from './store/store.module.js';
import { ShippingModule } from './shipping/shipping.module.js';
import { TrackingModule } from './tracking/tracking.module.js';
import { StatisticsModule } from './statistics/statistics.module.js';
import { AdsModule } from './ads/ads.module.js';
import { LandingPagesModule } from './landing-pages/landing-pages.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    RedisModule,
    CacheModule,
    HealthModule,
    AuthModule,
    UsersModule,
    AdminsModule,
    CategoriesModule,
    FamiliesModule,
    ProductsModule,
    StockModule,
    OffersModule,
    OrdersModule,
    CommentsModule,
    FaqModule,
    GalleryModule,
    PolicyModule,
    StoreModule,
    ShippingModule,
    TrackingModule,
    StatisticsModule,
    AdsModule,
    LandingPagesModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: RateLimitGuard }],
})
export class AppModule {}
