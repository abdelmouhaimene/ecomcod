import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Order lifecycle: customer account link, confirmation/shipping/payment
 * tracking, history table, and RETURN stock movements.
 */
export class OrderLifecycle1795750000000 implements MigrationInterface {
    name = 'OrderLifecycle1795750000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
          ALTER TABLE "orders"
          ADD COLUMN IF NOT EXISTS "userId" uuid,
          ADD COLUMN IF NOT EXISTS "paymentStatus" character varying(20) NOT NULL DEFAULT 'UNPAID',
          ADD COLUMN IF NOT EXISTS "stockState" character varying(20) NOT NULL DEFAULT 'NONE',
          ADD COLUMN IF NOT EXISTS "shipmentId" uuid,
          ADD COLUMN IF NOT EXISTS "trackingNumber" character varying(100),
          ADD COLUMN IF NOT EXISTS "shipmentStatus" character varying(30),
          ADD COLUMN IF NOT EXISTS "shipmentRawStatus" character varying(200),
          ADD COLUMN IF NOT EXISTS "shipmentMessage" text,
          ADD COLUMN IF NOT EXISTS "shippingError" text,
          ADD COLUMN IF NOT EXISTS "carrierFee" numeric(12,2),
          ADD COLUMN IF NOT EXISTS "callAttempts" integer NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS "postponedUntil" timestamptz,
          ADD COLUMN IF NOT EXISTS "cancelReason" text,
          ADD COLUMN IF NOT EXISTS "confirmedAt" timestamptz,
          ADD COLUMN IF NOT EXISTS "confirmedById" uuid,
          ADD COLUMN IF NOT EXISTS "shippedAt" timestamptz,
          ADD COLUMN IF NOT EXISTS "deliveredAt" timestamptz,
          ADD COLUMN IF NOT EXISTS "returnedAt" timestamptz,
          ADD COLUMN IF NOT EXISTS "cancelledAt" timestamptz
        `);
        // Orders created before this change were completed sales: their stock
        // already left, and POS sales are paid at the counter.
        await queryRunner.query(`
          UPDATE "orders" SET "stockState" = 'DEDUCTED'
          WHERE "status" = 'COMPLETED' AND "stockState" = 'NONE'
        `);
        await queryRunner.query(`
          UPDATE "orders" SET "paymentStatus" = 'PAID'
          WHERE "source" = 'POS' AND "status" = 'COMPLETED' AND "paymentStatus" = 'UNPAID'
        `);
        await queryRunner.query(`ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'NEW'`);
        await queryRunner.query(`
          DO $$ BEGIN
            ALTER TABLE "orders" ADD CONSTRAINT "FK_orders_user"
              FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL;
          EXCEPTION WHEN duplicate_object THEN NULL;
          END $$;
        `);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_orders_user" ON "orders" ("userId")`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_orders_status" ON "orders" ("status")`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_orders_shipment" ON "orders" ("shipmentId")`);

        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "order_events" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "orderId" uuid NOT NULL,
            "type" character varying(20) NOT NULL,
            "fromStatus" character varying(20),
            "toStatus" character varying(20),
            "message" text,
            "actorType" character varying(20) NOT NULL,
            "actorId" uuid,
            "actorName" character varying(150),
            "createdAt" timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT "PK_order_events" PRIMARY KEY ("id"),
            CONSTRAINT "FK_order_events_order" FOREIGN KEY ("orderId")
              REFERENCES "orders"("id") ON DELETE CASCADE
          )
        `);
        await queryRunner.query(
            `CREATE INDEX IF NOT EXISTS "IDX_order_events_order_time" ON "order_events" ("orderId", "createdAt")`,
        );

        // RETURN movements put units back (returns and cancelled confirmed orders).
        await queryRunner.query(`ALTER TABLE "stock_movements" DROP CONSTRAINT IF EXISTS "CHK_stock_movements_quantity"`);
        await queryRunner.query(`
          ALTER TABLE "stock_movements" ADD CONSTRAINT "CHK_stock_movements_quantity" CHECK (
            ("sourceType" = 'ENTRY' AND "quantity" > 0) OR
            ("sourceType" = 'SALE' AND "quantity" < 0) OR
            ("sourceType" = 'RETURN' AND "quantity" > 0)
          )
        `);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DELETE FROM "stock_movements" WHERE "sourceType" = 'RETURN'`);
        await queryRunner.query(`ALTER TABLE "stock_movements" DROP CONSTRAINT IF EXISTS "CHK_stock_movements_quantity"`);
        await queryRunner.query(`
          ALTER TABLE "stock_movements" ADD CONSTRAINT "CHK_stock_movements_quantity" CHECK (
            ("sourceType" = 'ENTRY' AND "quantity" > 0) OR ("sourceType" = 'SALE' AND "quantity" < 0)
          )
        `);
        await queryRunner.query(`DROP TABLE IF EXISTS "order_events"`);
        await queryRunner.query(`ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "FK_orders_user"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "IDX_orders_user"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "IDX_orders_status"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "IDX_orders_shipment"`);
        await queryRunner.query(`ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'COMPLETED'`);
        await queryRunner.query(`
          ALTER TABLE "orders"
          DROP COLUMN IF EXISTS "cancelledAt", DROP COLUMN IF EXISTS "returnedAt",
          DROP COLUMN IF EXISTS "deliveredAt", DROP COLUMN IF EXISTS "shippedAt",
          DROP COLUMN IF EXISTS "confirmedById", DROP COLUMN IF EXISTS "confirmedAt",
          DROP COLUMN IF EXISTS "cancelReason", DROP COLUMN IF EXISTS "postponedUntil",
          DROP COLUMN IF EXISTS "callAttempts", DROP COLUMN IF EXISTS "carrierFee",
          DROP COLUMN IF EXISTS "shippingError", DROP COLUMN IF EXISTS "shipmentMessage",
          DROP COLUMN IF EXISTS "shipmentRawStatus", DROP COLUMN IF EXISTS "shipmentStatus",
          DROP COLUMN IF EXISTS "trackingNumber", DROP COLUMN IF EXISTS "shipmentId",
          DROP COLUMN IF EXISTS "stockState", DROP COLUMN IF EXISTS "paymentStatus",
          DROP COLUMN IF EXISTS "userId"
        `);
    }
}
