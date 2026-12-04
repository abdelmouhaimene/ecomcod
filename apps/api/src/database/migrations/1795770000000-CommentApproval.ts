import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Customer reviews wait for the store's approval before showing on the home
 * page. Reviews that already exist stay visible.
 */
export class CommentApproval1795770000000 implements MigrationInterface {
    name = 'CommentApproval1795770000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "comments" ADD COLUMN IF NOT EXISTS "approved" boolean NOT NULL DEFAULT true`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "comments" DROP COLUMN IF EXISTS "approved"`);
    }
}
