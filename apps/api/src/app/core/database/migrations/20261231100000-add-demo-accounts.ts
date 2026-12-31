import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddDemoAccounts20261231100000 implements MigrationInterface {
	name = 'AddDemoAccounts20261231100000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (await queryRunner.hasTable('accounts')) {
			await queryRunner.query(
				`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "demoLastUsedAt" TIMESTAMP WITH TIME ZONE`,
			);
			await queryRunner.query(`ALTER TABLE "accounts" DROP CONSTRAINT IF EXISTS "chk_accounts_demo"`);
			await queryRunner.query(
				`ALTER TABLE "accounts" ADD CONSTRAINT "chk_accounts_demo" CHECK (
					("demoLastUsedAt" IS NULL AND "email" IS NOT NULL AND "password" IS NOT NULL)
					OR ("demoLastUsedAt" IS NOT NULL AND "email" IS NULL AND "password" IS NULL
						AND "notCounted" AND NOT "isOperator")
				)`,
			);
			await queryRunner.query(
				`ALTER TABLE "accounts" ALTER COLUMN "email" DROP NOT NULL, ALTER COLUMN "password" DROP NOT NULL`,
			);
		}
		if (await queryRunner.hasTable('operator_settings')) {
			await queryRunner.query(
				`ALTER TABLE "operator_settings"
					ADD COLUMN IF NOT EXISTS "demoOpen" boolean NOT NULL DEFAULT false,
					ADD COLUMN IF NOT EXISTS "demoLimit" integer NOT NULL DEFAULT 2000,
					ADD COLUMN IF NOT EXISTS "demoLastFullAt" TIMESTAMP WITH TIME ZONE`,
			);
		}
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (await queryRunner.hasTable('operator_settings')) {
			await queryRunner.query(
				`ALTER TABLE "operator_settings"
					DROP COLUMN IF EXISTS "demoOpen",
					DROP COLUMN IF EXISTS "demoLimit",
					DROP COLUMN IF EXISTS "demoLastFullAt"`,
			);
		}
		if (await queryRunner.hasTable('accounts')) {
			await queryRunner.query(`DELETE FROM "accounts" WHERE "email" IS NULL`);
			await queryRunner.query(`ALTER TABLE "accounts" DROP CONSTRAINT IF EXISTS "chk_accounts_demo"`);
			await queryRunner.query(
				`ALTER TABLE "accounts"
					ALTER COLUMN "email" SET NOT NULL,
					ALTER COLUMN "password" SET NOT NULL,
					DROP COLUMN IF EXISTS "demoLastUsedAt"`,
			);
		}
	}
}
