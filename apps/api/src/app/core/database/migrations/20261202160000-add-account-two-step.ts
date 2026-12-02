import {MigrationInterface, QueryRunner} from 'typeorm';

/** Two-step login: every existing account starts with it off. */
export class AddAccountTwoStep20261202160000 implements MigrationInterface {
	name = 'AddAccountTwoStep20261202160000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "twoStepSecret" varchar(255)`);
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "twoStepBackupCodeHashes" text[] NOT NULL DEFAULT '{}'`,
		);
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "twoStepLastStep" bigint`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "twoStepLastStep"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "twoStepBackupCodeHashes"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "twoStepSecret"`);
	}
}
