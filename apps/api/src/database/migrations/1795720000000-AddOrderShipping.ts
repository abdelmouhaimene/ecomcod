import { MigrationInterface, QueryRunner } from 'typeorm';

/** Customer first/last name and the carrier chosen at checkout. */
export class AddOrderShipping1795720000000 implements MigrationInterface {
    name = 'AddOrderShipping1795720000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
          ALTER TABLE "orders"
          ADD COLUMN IF NOT EXISTS "customerFirstName" character varying(100),
          ADD COLUMN IF NOT EXISTS "customerLastName" character varying(100),
          ADD COLUMN IF NOT EXISTS "shippingCarrierCode" character varying(50),
          ADD COLUMN IF NOT EXISTS "shippingCarrierName" character varying(100),
          ADD COLUMN IF NOT EXISTS "deliveryType" character varying(20),
          ADD COLUMN IF NOT EXISTS "stopDeskId" character varying(100),
          ADD COLUMN IF NOT EXISTS "stopDeskName" character varying(200)
        `);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
          ALTER TABLE "orders"
          DROP COLUMN IF EXISTS "stopDeskName",
          DROP COLUMN IF EXISTS "stopDeskId",
          DROP COLUMN IF EXISTS "deliveryType",
          DROP COLUMN IF EXISTS "shippingCarrierName",
          DROP COLUMN IF EXISTS "shippingCarrierCode",
          DROP COLUMN IF EXISTS "customerLastName",
          DROP COLUMN IF EXISTS "customerFirstName"
        `);
    }
}
