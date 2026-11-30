import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Initial shipping tables. Idempotent like the API migrations, so it is safe
 * to run against a database where `synchronize` already created them.
 */
export class CreateShipping1795700000000 implements MigrationInterface {
  name = 'CreateShipping1795700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shipping_carrier_accounts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "carrierCode" varchar(50) NOT NULL,
        "enabled" boolean NOT NULL DEFAULT false,
        "displayName" varchar(100),
        "credentialsEncrypted" text,
        "settings" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "webhookToken" varchar(64) NOT NULL,
        "sortOrder" integer NOT NULL DEFAULT 0,
        "lastVerifiedAt" timestamptz,
        "lastSyncedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shipping_carrier_accounts" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_shipping_carrier_accounts_code" ON "shipping_carrier_accounts" ("carrierCode")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_shipping_carrier_accounts_webhook" ON "shipping_carrier_accounts" ("webhookToken")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shipping_carrier_locations" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "carrierCode" varchar(50) NOT NULL,
        "kind" varchar(20) NOT NULL,
        "externalId" varchar(100) NOT NULL,
        "externalParentId" varchar(100),
        "name" varchar(200) NOT NULL,
        "nameAr" varchar(200),
        "address" varchar(300),
        "wilayaCode" varchar(2),
        "communeCode" varchar(4),
        "matchStatus" varchar(20) NOT NULL DEFAULT 'UNMATCHED',
        "candidates" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "homeAvailable" boolean NOT NULL DEFAULT true,
        "stopDeskAvailable" boolean NOT NULL DEFAULT true,
        "active" boolean NOT NULL DEFAULT true,
        "raw" jsonb,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shipping_carrier_locations" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_shipping_locations_external" ON "shipping_carrier_locations" ("carrierCode", "kind", "externalId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shipping_locations_commune" ON "shipping_carrier_locations" ("carrierCode", "kind", "communeCode")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shipping_locations_wilaya" ON "shipping_carrier_locations" ("carrierCode", "kind", "wilayaCode")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shipping_shipments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "orderId" uuid NOT NULL,
        "orderNumber" varchar(40) NOT NULL,
        "carrierCode" varchar(50) NOT NULL,
        "deliveryType" varchar(20) NOT NULL,
        "wilayaCode" varchar(2) NOT NULL,
        "communeCode" varchar(4) NOT NULL,
        "stopDeskId" varchar(100),
        "recipient" jsonb NOT NULL,
        "trackingNumber" varchar(100),
        "externalId" varchar(100),
        "status" varchar(30) NOT NULL DEFAULT 'PENDING',
        "rawStatus" varchar(200),
        "codAmount" numeric(12,2) NOT NULL,
        "quotedFee" numeric(12,2),
        "labelUrl" varchar(1000),
        "requestPayload" jsonb,
        "carrierResponse" jsonb,
        "lastError" text,
        "lastStatusAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shipping_shipments" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shipping_shipments_order" ON "shipping_shipments" ("orderId")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_shipping_shipments_tracking" ON "shipping_shipments" ("carrierCode", "trackingNumber") WHERE "trackingNumber" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shipping_shipments_status" ON "shipping_shipments" ("status")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shipping_shipment_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "shipmentId" uuid NOT NULL,
        "status" varchar(30) NOT NULL,
        "rawStatus" varchar(200) NOT NULL,
        "message" text,
        "location" varchar(200),
        "occurredAt" timestamptz NOT NULL,
        "source" varchar(20) NOT NULL,
        "dedupeKey" varchar(200) NOT NULL,
        "raw" jsonb,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shipping_shipment_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shipping_events_shipment" FOREIGN KEY ("shipmentId")
          REFERENCES "shipping_shipments"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_shipping_events_dedupe" ON "shipping_shipment_events" ("shipmentId", "dedupeKey")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shipping_events_shipment_time" ON "shipping_shipment_events" ("shipmentId", "occurredAt")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shipping_webhook_deliveries" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "carrierCode" varchar(50) NOT NULL,
        "method" varchar(10) NOT NULL,
        "headers" jsonb,
        "query" jsonb,
        "body" jsonb,
        "result" varchar(20) NOT NULL,
        "updatesApplied" integer NOT NULL DEFAULT 0,
        "error" text,
        "receivedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shipping_webhook_deliveries" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shipping_webhooks_carrier_time" ON "shipping_webhook_deliveries" ("carrierCode", "receivedAt")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "shipping_webhook_deliveries"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shipping_shipment_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shipping_shipments"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shipping_carrier_locations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shipping_carrier_accounts"`);
  }
}
