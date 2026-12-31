import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CreateShipping1795700000000 } from './migrations/1795700000000-CreateShipping.js';
import { AddShipmentPayment1795740000000 } from './migrations/1795740000000-AddShipmentPayment.js';
import { PendingApiEvents1795780000000 } from './migrations/1795780000000-PendingApiEvents.js';

/**
 * Shares the API's Postgres database. Every table is prefixed `shipping_` and
 * migrations are tracked in their own table, so the two services never touch
 * each other's schema.
 */
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const isProduction = config.get<string>('NODE_ENV') === 'production';
        return {
          type: 'postgres',
          host: config.get<string>('DATABASE_HOST'),
          port: config.get<number>('DATABASE_PORT'),
          username: config.get<string>('DATABASE_USER'),
          password: config.get<string>('DATABASE_PASSWORD'),
          database: config.get<string>('DATABASE_NAME'),
          autoLoadEntities: true,
          // WARNING: never synchronize in production; migrations own the schema there.
          synchronize: !isProduction,
          migrations: [CreateShipping1795700000000, AddShipmentPayment1795740000000, PendingApiEvents1795780000000],
          migrationsRun: true,
          migrationsTableName: 'shipping_migrations',
          // The bundled Postgres container has no TLS; set DATABASE_SSL=true for a hosted database.
          ssl: config.get<string>('DATABASE_SSL') === 'true' ? { rejectUnauthorized: false } : false,
        };
      },
    }),
  ],
})
export class DatabaseModule {}
