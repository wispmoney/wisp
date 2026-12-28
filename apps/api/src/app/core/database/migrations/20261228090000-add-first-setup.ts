import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddFirstSetup20261228090000 implements MigrationInterface {
	name = 'AddFirstSetup20261228090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		if (await queryRunner.hasColumn('accounts', 'setupDoneAt')) return;
		await queryRunner.query(
			`ALTER TABLE "accounts"
				ADD COLUMN "setupDoneAt" timestamptz,
				ADD COLUMN "statementBankId" character varying(64),
				ADD COLUMN "addDataReminderAt" timestamptz`,
		);
		await queryRunner.query('UPDATE "accounts" SET "setupDoneAt" = now()');
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`ALTER TABLE "accounts"
				DROP COLUMN IF EXISTS "setupDoneAt",
				DROP COLUMN IF EXISTS "statementBankId",
				DROP COLUMN IF EXISTS "addDataReminderAt"`,
		);
	}
}
