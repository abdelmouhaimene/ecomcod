import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Cash-on-delivery payment tracking and the latest carrier message. */
export class AddShipmentPayment1795740000000 implements MigrationInterface {
  name = 'AddShipmentPayment1795740000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shipping_shipments"
      ADD COLUMN IF NOT EXISTS "paymentStatus" varchar(20) NOT NULL DEFAULT 'UNPAID',
      ADD COLUMN IF NOT EXISTS "rawPaymentStatus" varchar(100),
      ADD COLUMN IF NOT EXISTS "lastMessage" text
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shipping_shipments"
      DROP COLUMN IF EXISTS "lastMessage",
      DROP COLUMN IF EXISTS "rawPaymentStatus",
      DROP COLUMN IF EXISTS "paymentStatus"
    `);
  }
}
