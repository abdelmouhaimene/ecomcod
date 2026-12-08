import { MigrationInterface, QueryRunner } from 'typeorm';

/** Landing pages: a slug, ordered images and a product or offer at the end. */
export class CreateLandingPages1795800000000 implements MigrationInterface {
    name = 'CreateLandingPages1795800000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "landing_pages" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "slug" character varying(80) NOT NULL,
            "title" character varying(150) NOT NULL,
            "targetType" character varying(10) NOT NULL,
            "productId" uuid,
            "offerId" uuid,
            "images" jsonb NOT NULL DEFAULT '[]'::jsonb,
            "isActive" boolean NOT NULL DEFAULT true,
            "createdAt" timestamptz NOT NULL DEFAULT now(),
            "updatedAt" timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT "PK_landing_pages" PRIMARY KEY ("id"),
            CONSTRAINT "FK_landing_pages_product" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL,
            CONSTRAINT "FK_landing_pages_offer" FOREIGN KEY ("offerId") REFERENCES "offers"("id") ON DELETE SET NULL,
            CONSTRAINT "CHK_landing_pages_target" CHECK ("targetType" IN ('PRODUCT', 'OFFER'))
          )
        `);
        await queryRunner.query(
            `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_landing_pages_slug" ON "landing_pages" ("slug")`,
        );
        await queryRunner.query(
            `CREATE INDEX IF NOT EXISTS "IDX_landing_pages_product" ON "landing_pages" ("productId")`,
        );
        await queryRunner.query(
            `CREATE INDEX IF NOT EXISTS "IDX_landing_pages_offer" ON "landing_pages" ("offerId")`,
        );
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE IF EXISTS "landing_pages"`);
    }
}
