import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the `stock` staff role (orders + stock management). The enum type is
 * created by TypeORM for the admins table, so only extend it when it exists.
 */
export class AddStockAdminRole1795790000000 implements MigrationInterface {
    name = 'AddStockAdminRole1795790000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'admins_role_enum') THEN
                    ALTER TYPE "admins_role_enum" ADD VALUE IF NOT EXISTS 'stock';
                END IF;
            END
            $$;
        `);
    }

    async down(): Promise<void> {
        // Postgres cannot drop a value from an enum type; demote stock accounts by hand if needed.
    }
}
