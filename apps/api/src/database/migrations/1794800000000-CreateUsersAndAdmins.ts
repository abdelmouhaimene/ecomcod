import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Accounts tables. Development databases got them from `synchronize`, which is
 * off in production, so a new server needs this migration. It is dated before
 * CreateCatalog because later migrations alter and reference both tables, and
 * it changes nothing where they already exist.
 */
export class CreateUsersAndAdmins1794800000000 implements MigrationInterface {
    name = 'CreateUsersAndAdmins1794800000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "users" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "fullName" character varying(100),
            "phoneNumber" character varying(10),
            "email" character varying(100) NOT NULL,
            "googleId" character varying(255),
            "password" character varying(255),
            "emailVerifiedAt" TIMESTAMPTZ,
            "isActive" boolean NOT NULL DEFAULT true,
            "lastLoginAt" TIMESTAMPTZ,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT "PK_users" PRIMARY KEY ("id"),
            CONSTRAINT "UQ_users_email" UNIQUE ("email"),
            CONSTRAINT "UQ_users_googleId" UNIQUE ("googleId")
          )
        `);

        // Postgres has no CREATE TYPE IF NOT EXISTS.
        await queryRunner.query(`
          DO $$
          BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'admins_role_enum') THEN
              CREATE TYPE "admins_role_enum" AS ENUM ('system', 'manager', 'agent', 'stock');
            END IF;
          END $$;
        `);

        await queryRunner.query(`
          CREATE TABLE IF NOT EXISTS "admins" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "username" character varying(50) NOT NULL,
            "password" character varying(255) NOT NULL,
            "role" "admins_role_enum" NOT NULL DEFAULT 'agent',
            "isActive" boolean NOT NULL DEFAULT true,
            "lastLoginAt" TIMESTAMPTZ,
            "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
            "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT "PK_admins" PRIMARY KEY ("id"),
            CONSTRAINT "UQ_admins_username" UNIQUE ("username")
          )
        `);
        await queryRunner.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS "UQ_admins_single_system"
          ON "admins" ("role") WHERE "role" = 'system'
        `);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE IF EXISTS "admins", "users" CASCADE`);
        await queryRunner.query(`DROP TYPE IF EXISTS "admins_role_enum"`);
    }
}
