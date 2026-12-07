import { MigrationInterface, QueryRunner } from 'typeorm';

/** Ad accounts, their currency top-ups, campaigns (linked to products) and daily spend. */
export class CreateAdSpend1795780000000 implements MigrationInterface {
    name = 'CreateAdSpend1795780000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "ad_accounts" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "platform" character varying(20) NOT NULL,
            "name" character varying(100) NOT NULL,
            "externalId" character varying(100),
            "currency" character varying(3) NOT NULL,
            "defaultRate" numeric(12,4),
            "createdAt" timestamptz NOT NULL DEFAULT now(),
            "updatedAt" timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT "PK_ad_accounts" PRIMARY KEY ("id"),
            CONSTRAINT "CHK_ad_accounts_rate" CHECK ("defaultRate" IS NULL OR "defaultRate" > 0)
          )
        `);

        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "ad_topups" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "accountId" uuid NOT NULL,
            "date" date NOT NULL,
            "amount" numeric(12,2) NOT NULL,
            "amountDzd" numeric(14,2) NOT NULL,
            "note" character varying(200),
            "createdAt" timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT "PK_ad_topups" PRIMARY KEY ("id"),
            CONSTRAINT "FK_ad_topups_account" FOREIGN KEY ("accountId") REFERENCES "ad_accounts"("id") ON DELETE CASCADE,
            CONSTRAINT "CHK_ad_topups_amounts" CHECK ("amount" > 0 AND "amountDzd" > 0)
          )
        `);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ad_topups_account" ON "ad_topups" ("accountId")`);

        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "ad_campaigns" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "accountId" uuid NOT NULL,
            "name" character varying(200) NOT NULL,
            "externalId" character varying(100),
            "productId" uuid,
            "createdAt" timestamptz NOT NULL DEFAULT now(),
            "updatedAt" timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT "PK_ad_campaigns" PRIMARY KEY ("id"),
            CONSTRAINT "FK_ad_campaigns_account" FOREIGN KEY ("accountId") REFERENCES "ad_accounts"("id") ON DELETE CASCADE,
            CONSTRAINT "FK_ad_campaigns_product" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL
          )
        `);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ad_campaigns_account" ON "ad_campaigns" ("accountId")`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ad_campaigns_product" ON "ad_campaigns" ("productId")`);
        await queryRunner.query(
            `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_ad_campaigns_account_external" ON "ad_campaigns" ("accountId", "externalId") WHERE "externalId" IS NOT NULL`,
        );

        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "ad_spend" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "campaignId" uuid NOT NULL,
            "date" date NOT NULL,
            "amount" numeric(12,2) NOT NULL,
            "impressions" integer,
            "clicks" integer,
            "reportedPurchases" integer,
            "source" character varying(10) NOT NULL,
            "createdAt" timestamptz NOT NULL DEFAULT now(),
            "updatedAt" timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT "PK_ad_spend" PRIMARY KEY ("id"),
            CONSTRAINT "FK_ad_spend_campaign" FOREIGN KEY ("campaignId") REFERENCES "ad_campaigns"("id") ON DELETE CASCADE,
            CONSTRAINT "CHK_ad_spend_amount" CHECK ("amount" >= 0)
          )
        `);
        await queryRunner.query(
            `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_ad_spend_campaign_date" ON "ad_spend" ("campaignId", "date")`,
        );
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ad_spend_date" ON "ad_spend" ("date")`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE IF EXISTS "ad_spend"`);
        await queryRunner.query(`DROP TABLE IF EXISTS "ad_campaigns"`);
        await queryRunner.query(`DROP TABLE IF EXISTS "ad_topups"`);
        await queryRunner.query(`DROP TABLE IF EXISTS "ad_accounts"`);
    }
}
