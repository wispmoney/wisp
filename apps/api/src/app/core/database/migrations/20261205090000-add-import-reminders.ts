import {MigrationInterface, QueryRunner} from 'typeorm';

const COLUMNS = ['importReminderDay', 'importRemindersUnanswered', 'importReminderSentAt', 'importReminderToken'];

/** An imported-files account's import reminder email, off for every existing account. */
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
		await queryRunner.query(
			`CREATE UNIQUE INDEX IF NOT EXISTS "idx_bank_accounts_import_reminder_token" ON "bank_accounts" ("importReminderToken")
				WHERE "importReminderToken" IS NOT NULL`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_accounts'))) return;
		await queryRunner.query(`DROP INDEX IF EXISTS "idx_bank_accounts_import_reminder_token"`);
		for (const column of COLUMNS) {
			await queryRunner.query(`ALTER TABLE "bank_accounts" DROP COLUMN IF EXISTS "${column}"`);
		}
	}
}
