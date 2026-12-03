import {MigrationInterface, QueryRunner} from 'typeorm';

/**
 * The inactive-account rule's warning days on each account, and the day its unused time can start from. No visit was
 * stored before the rule, so every existing account starts counting from the day this runs.
 */
export class AddInactiveAccountCleanup20261206153000 implements MigrationInterface {
	name = 'AddInactiveAccountCleanup20261206153000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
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
