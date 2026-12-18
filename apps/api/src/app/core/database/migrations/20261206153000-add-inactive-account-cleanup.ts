import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddInactiveAccountCleanup20261206153000 implements MigrationInterface {
	name = 'AddInactiveAccountCleanup20261206153000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`ALTER TABLE "accounts"
				ADD COLUMN IF NOT EXISTS "inactivityCountsFrom" date NOT NULL DEFAULT CURRENT_DATE,
				ADD COLUMN IF NOT EXISTS "inactivityFirstWarningOn" date,
				ADD COLUMN IF NOT EXISTS "inactivitySecondWarningOn" date`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`ALTER TABLE "accounts"
				DROP COLUMN IF EXISTS "inactivitySecondWarningOn",
				DROP COLUMN IF EXISTS "inactivityFirstWarningOn",
				DROP COLUMN IF EXISTS "inactivityCountsFrom"`,
		);
	}
}
