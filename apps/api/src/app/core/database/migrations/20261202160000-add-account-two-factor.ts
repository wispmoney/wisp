import {MigrationInterface, QueryRunner} from 'typeorm';

/** Two-factor authentication: every existing account starts with it off. */
export class AddAccountTwoFactor20261202160000 implements MigrationInterface {
	name = 'AddAccountTwoFactor20261202160000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "twoFactorSecret" varchar(255)`);
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "twoFactorBackupCodeHashes" text[] NOT NULL DEFAULT '{}'`,
		);
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "twoFactorLastStep" bigint`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "twoFactorLastStep"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "twoFactorBackupCodeHashes"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "twoFactorSecret"`);
	}
}
