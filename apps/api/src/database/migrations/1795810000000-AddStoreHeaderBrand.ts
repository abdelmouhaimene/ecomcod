import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds the choice of what the storefront navbar shows, and its optional image. */
export class AddStoreHeaderBrand1795810000000 implements MigrationInterface {
    name = 'AddStoreHeaderBrand1795810000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
          ALTER TABLE "store_settings"
          ADD COLUMN IF NOT EXISTS "headerBrand" character varying(10) NOT NULL DEFAULT 'both'
        `);
        await queryRunner.query(`
          ALTER TABLE "store_settings"
          ADD COLUMN IF NOT EXISTS "headerLogo" character varying(500) NOT NULL DEFAULT ''
        `);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "store_settings" DROP COLUMN IF EXISTS "headerLogo"`);
        await queryRunner.query(`ALTER TABLE "store_settings" DROP COLUMN IF EXISTS "headerBrand"`);
    }
}
