import {MigrationInterface, QueryRunner} from 'typeorm';

/** Each account's AI allowance, and the waiting date and re-run mark of transaction rows. */
export class AddAiAllowance20261207090000 implements MigrationInterface {
	name = 'AddAiAllowance20261207090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts')) || !(await queryRunner.hasTable('bank_transactions'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "aiAllowanceBalance" integer`);
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "aiAllowanceUpdatedOn" date`);
		await queryRunner.query(`ALTER TABLE "bank_transactions" ADD COLUMN IF NOT EXISTS "categoryWaitingUntil" date`);
		await queryRunner.query(
			`ALTER TABLE "bank_transactions" ADD COLUMN IF NOT EXISTS "categoryRerunAt" timestamptz`,
		);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_bank_transactions_account_waiting" ON "bank_transactions" ("bankAccountId")
			WHERE "categoryWaitingUntil" IS NOT NULL`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (await queryRunner.hasTable('bank_transactions')) {
			await queryRunner.query(`DROP INDEX IF EXISTS "idx_bank_transactions_account_waiting"`);
			await queryRunner.query(`ALTER TABLE "bank_transactions" DROP COLUMN IF EXISTS "categoryRerunAt"`);
			await queryRunner.query(`ALTER TABLE "bank_transactions" DROP COLUMN IF EXISTS "categoryWaitingUntil"`);
		}
		if (await queryRunner.hasTable('accounts')) {
			await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "aiAllowanceUpdatedOn"`);
			await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "aiAllowanceBalance"`);
		}
	}
}
