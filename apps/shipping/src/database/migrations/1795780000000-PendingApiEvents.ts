import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Status changes waiting to reach the API, retried until it accepts them. */
export class PendingApiEvents1795780000000 implements MigrationInterface {
  name = 'PendingApiEvents1795780000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shipping_pending_api_events" (
        "shipmentId" uuid NOT NULL,
        "payload" jsonb NOT NULL,
        "attempts" integer NOT NULL DEFAULT 0,
        "nextAttemptAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "lastError" text,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shipping_pending_api_events" PRIMARY KEY ("shipmentId")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_shipping_pending_api_events_due" ON "shipping_pending_api_events" ("nextAttemptAt")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "shipping_pending_api_events"`);
  }
}
