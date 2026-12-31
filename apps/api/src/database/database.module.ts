import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { CreateUsersAndAdmins1794800000000 } from './migrations/1794800000000-CreateUsersAndAdmins.js';
import { CreateCatalog1794883200000 } from './migrations/1794883200000-CreateCatalog.js';
import { CreateStock1794973200000 } from './migrations/1794973200000-CreateStock.js';
import { CreateVariantSkusAndMovements1795065600000 } from './migrations/1795065600000-CreateVariantSkusAndMovements.js';
import { CreateFamiliesOffersOrders1795152000000 } from './migrations/1795152000000-CreateFamiliesOffersOrders.js';
import { ReshapeVariantsAndStockEntries1795248000000 } from './migrations/1795248000000-ReshapeVariantsAndStockEntries.js';
import { ProductScopedOffers1795324400000 } from './migrations/1795324400000-ProductScopedOffers.js';
import { SupplierContacts1795410000000 } from './migrations/1795410000000-SupplierContacts.js';
import { CategoryIcon1795410800000 } from './migrations/1795410800000-CategoryIcon.js';
import { CreateComments1795411600000 } from './migrations/1795411600000-CreateComments.js';
import { CreateGallery1795412400000 } from './migrations/1795412400000-CreateGallery.js';
import { CreateStore1795413200000 } from './migrations/1795413200000-CreateStore.js';
import { AddOrderDeliveryDetails1795464000000 } from './migrations/1795464000000-AddOrderDeliveryDetails.js';
import { AddUserProfileLocation1795465000000 } from './migrations/1795465000000-AddUserProfileLocation.js';
import { CreateFaqAndPolicy1795550000000 } from './migrations/1795550000000-CreateFaqAndPolicy.js';
import { AddStoreHomeVideo1795630000000 } from './migrations/1795630000000-AddStoreHomeVideo.js';
import { AddOrderShipping1795720000000 } from './migrations/1795720000000-AddOrderShipping.js';
import { AddProductDimensions1795730000000 } from './migrations/1795730000000-AddProductDimensions.js';
import { OrderLifecycle1795750000000 } from './migrations/1795750000000-OrderLifecycle.js';
import { CreateTracking1795760000000 } from './migrations/1795760000000-CreateTracking.js';
import { CommentApproval1795770000000 } from './migrations/1795770000000-CommentApproval.js';
import { CreateAdSpend1795780000000 } from './migrations/1795780000000-CreateAdSpend.js';
import { AddStockAdminRole1795790000000 } from './migrations/1795790000000-AddStockAdminRole.js';
import { CreateLandingPages1795800000000 } from './migrations/1795800000000-CreateLandingPages.js';
import { AddStoreHeaderBrand1795810000000 } from './migrations/1795810000000-AddStoreHeaderBrand.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const isProduction = configService.get<string>('NODE_ENV') === 'production';

        // Migrations are idempotent (IF NOT EXISTS / DO blocks) and run before
        // synchronize. Running them in every environment makes sure existing
        // development data is backfilled (e.g. stock lines get a DEFAULT SKU)
        // before TypeORM applies new NOT NULL columns.
        const migrations = [
          CreateUsersAndAdmins1794800000000,
          CreateCatalog1794883200000,
          CreateStock1794973200000,
          CreateVariantSkusAndMovements1795065600000,
          CreateFamiliesOffersOrders1795152000000,
          ReshapeVariantsAndStockEntries1795248000000,
          ProductScopedOffers1795324400000,
          SupplierContacts1795410000000,
          CategoryIcon1795410800000,
          CreateComments1795411600000,
          CreateGallery1795412400000,
          CreateStore1795413200000,
          AddOrderDeliveryDetails1795464000000,
          AddUserProfileLocation1795465000000,
          CreateFaqAndPolicy1795550000000,
          AddStoreHomeVideo1795630000000,
          AddOrderShipping1795720000000,
          AddProductDimensions1795730000000,
          OrderLifecycle1795750000000,
          CreateTracking1795760000000,
          CommentApproval1795770000000,
          CreateAdSpend1795780000000,
          AddStockAdminRole1795790000000,
          CreateLandingPages1795800000000,
          AddStoreHeaderBrand1795810000000,
        ];

        return {
          type: 'postgres',
          host: configService.get<string>('DATABASE_HOST'),
          port: configService.get<number>('DATABASE_PORT'),
          username: configService.get<string>('DATABASE_USER'),
          password: configService.get<string>('DATABASE_PASSWORD'),
          database: configService.get<string>('DATABASE_NAME'),
          autoLoadEntities: true,
          // WARNING: synchronize should be false in production, using migrations instead
          synchronize: !isProduction,
          migrations,
          migrationsRun: true,
          // The bundled Postgres container has no TLS; set DATABASE_SSL=true for a hosted database.
          ssl: configService.get<string>('DATABASE_SSL') === 'true' ? { rejectUnauthorized: false } : false,
        };
      },
    }),
  ],
})
export class DatabaseModule {}
