import { MigrationInterface, QueryRunner } from 'typeorm';

/** Ad pixels, the server-side event outbox, and order attribution. */
export class CreateTracking1795760000000 implements MigrationInterface {
    name = 'CreateTracking1795760000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "tracking_pixels" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "platform" character varying(20) NOT NULL,
            "name" character varying(100) NOT NULL,
            "pixelId" character varying(100) NOT NULL,
            "enabled" boolean NOT NULL DEFAULT true,
            "browserEnabled" boolean NOT NULL DEFAULT true,
            "serverEnabled" boolean NOT NULL DEFAULT false,
            "accessTokenEncrypted" text,
            "testEventCode" character varying(100),
            "events" jsonb NOT NULL DEFAULT '[]',
            "purchaseTrigger" character varying(20) NOT NULL DEFAULT 'PLACED',
            "settings" jsonb NOT NULL DEFAULT '{}',
            "lastSentAt" timestamptz,
            "lastError" text,
            "lastErrorAt" timestamptz,
            "createdAt" timestamptz NOT NULL DEFAULT now(),
            "updatedAt" timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT "PK_tracking_pixels" PRIMARY KEY ("id")
          )
        `);
        await queryRunner.query(
            `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_tracking_pixels_platform_pixel" ON "tracking_pixels" ("platform", "pixelId")`,
        );

        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "tracking_events" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "pixelId" uuid NOT NULL,
            "platform" character varying(20) NOT NULL,
            "eventName" character varying(40) NOT NULL,
            "eventId" character varying(100) NOT NULL,
            "origin" character varying(20) NOT NULL,
            "orderId" uuid,
            "orderNumber" character varying(40),
            "payload" jsonb NOT NULL,
            "status" character varying(20) NOT NULL DEFAULT 'PENDING',
            "attempts" integer NOT NULL DEFAULT 0,
            "nextAttemptAt" timestamptz NOT NULL DEFAULT now(),
            "lastError" text,
            "response" text,
            "createdAt" timestamptz NOT NULL DEFAULT now(),
            "sentAt" timestamptz,
            CONSTRAINT "PK_tracking_events" PRIMARY KEY ("id"),
            CONSTRAINT "FK_tracking_events_pixel" FOREIGN KEY ("pixelId") REFERENCES "tracking_pixels"("id") ON DELETE CASCADE
          )
        `);
        await queryRunner.query(
            `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_tracking_events_pixel_event" ON "tracking_events" ("pixelId", "eventName", "eventId")`,
        );
        await queryRunner.query(
            `CREATE INDEX IF NOT EXISTS "IDX_tracking_events_due" ON "tracking_events" ("status", "nextAttemptAt")`,
        );
        await queryRunner.query(
            `CREATE INDEX IF NOT EXISTS "IDX_tracking_events_created" ON "tracking_events" ("createdAt")`,
        );

        await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "attribution" jsonb`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "attribution"`);
        await queryRunner.query(`DROP TABLE IF EXISTS "tracking_events"`);
        await queryRunner.query(`DROP TABLE IF EXISTS "tracking_pixels"`);
    }
}
