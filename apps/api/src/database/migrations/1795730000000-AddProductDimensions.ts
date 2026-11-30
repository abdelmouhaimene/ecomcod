import { MigrationInterface, QueryRunner } from 'typeorm';

/** Per-unit shipping weight (kg) and size (cm), used to price delivery. */
export class AddProductDimensions1795730000000 implements MigrationInterface {
    name = 'AddProductDimensions1795730000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
          ALTER TABLE "products"
          ADD COLUMN IF NOT EXISTS "weight" numeric(8,3),
          ADD COLUMN IF NOT EXISTS "length" numeric(7,1),
          ADD COLUMN IF NOT EXISTS "width" numeric(7,1),
          ADD COLUMN IF NOT EXISTS "height" numeric(7,1)
        `);
        await queryRunner.query(`
          DO $$ BEGIN
            ALTER TABLE "products" ADD CONSTRAINT "CHK_products_dimensions" CHECK (
              ("weight" IS NULL OR "weight" > 0) AND ("length" IS NULL OR "length" > 0) AND
              ("width" IS NULL OR "width" > 0) AND ("height" IS NULL OR "height" > 0)
            );
          EXCEPTION WHEN duplicate_object THEN NULL;
          END $$;
        `);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "CHK_products_dimensions"`);
        await queryRunner.query(`
          ALTER TABLE "products"
          DROP COLUMN IF EXISTS "height",
          DROP COLUMN IF EXISTS "width",
          DROP COLUMN IF EXISTS "length",
          DROP COLUMN IF EXISTS "weight"
        `);
    }
}
