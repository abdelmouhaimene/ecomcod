import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CarriersModule } from './carriers/carriers.module.js';
import { CommonModule } from './common/common.module.js';
import { InternalApiKeyGuard } from './common/guards/internal-api-key.guard.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { GeographyModule } from './geography/geography.module.js';
import { HealthController } from './health/health.controller.js';
import { ProvidersModule } from './providers/providers.module.js';
import { QuotesModule } from './quotes/quotes.module.js';
import { ShipmentsModule } from './shipments/shipments.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    CommonModule,
    ProvidersModule,
    CarriersModule,
    GeographyModule,
    QuotesModule,
    ShipmentsModule,
    WebhooksModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: InternalApiKeyGuard }],
})
export class AppModule {}
