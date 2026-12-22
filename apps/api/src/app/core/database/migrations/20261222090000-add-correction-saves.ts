import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddCorrectionSaves20261222090000 implements MigrationInterface {
	name = 'AddCorrectionSaves20261222090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('correction_undos'))) return;
		await queryRunner.query(`
			ALTER TABLE "correction_undos"
				ADD COLUMN IF NOT EXISTS "saveId" uuid,
				ADD COLUMN IF NOT EXISTS "saveHash" varchar(64)`);
		await queryRunner.query(
			`CREATE UNIQUE INDEX IF NOT EXISTS "uq_correction_undos_account_save" ON "correction_undos" ("accountId", "saveId")`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP INDEX IF EXISTS "uq_correction_undos_account_save"`);
		await queryRunner.query(`
			ALTER TABLE IF EXISTS "correction_undos"
				DROP COLUMN IF EXISTS "saveHash",
				DROP COLUMN IF EXISTS "saveId"`);
	}
}
