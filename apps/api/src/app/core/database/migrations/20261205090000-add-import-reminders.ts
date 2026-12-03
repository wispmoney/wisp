import {MigrationInterface, QueryRunner} from 'typeorm';

const COLUMNS = ['importReminderDay', 'importRemindersUnanswered', 'importReminderSentAt', 'importReminderToken'];

/**
 * An imported-files account's import reminder email, off for every existing account, and the Getting started step that
 * sets one, offered only to accounts made from now on: older accounts finished setup without it.
 */
export class AddImportReminders20261205090000 implements MigrationInterface {
	name = 'AddImportReminders20261205090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('bank_accounts'))) return;
		await queryRunner.query(
			`ALTER TABLE "bank_accounts"
				ADD COLUMN IF NOT EXISTS "importReminderDay" smallint,
				ADD COLUMN IF NOT EXISTS "importRemindersUnanswered" smallint NOT NULL DEFAULT 0,
				ADD COLUMN IF NOT EXISTS "importReminderSentAt" timestamptz,
				ADD COLUMN IF NOT EXISTS "importReminderToken" varchar(64)`,
		);
		if (!(await queryRunner.hasColumn('accounts', 'importReminderStep'))) {
			// A constant default fills existing rows without rewriting the table; new rows then take the entity's default.
			await queryRunner.query(
				`ALTER TABLE "accounts" ADD COLUMN "importReminderStep" boolean NOT NULL DEFAULT false`,
			);
			await queryRunner.query(`ALTER TABLE "accounts" ALTER COLUMN "importReminderStep" SET DEFAULT true`);
		}
		await queryRunner.query(
			`CREATE UNIQUE INDEX IF NOT EXISTS "idx_bank_accounts_import_reminder_token" ON "bank_accounts" ("importReminderToken")
				WHERE "importReminderToken" IS NOT NULL`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "importReminderStep"`);
		await queryRunner.query(`DROP INDEX IF EXISTS "idx_bank_accounts_import_reminder_token"`);
		for (const column of COLUMNS) {
			await queryRunner.query(`ALTER TABLE "bank_accounts" DROP COLUMN IF EXISTS "${column}"`);
		}
	}
}
