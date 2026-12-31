import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddCorrectionLeftAsIs20261231120000 implements MigrationInterface {
	name = 'AddCorrectionLeftAsIs20261231120000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			`ALTER TABLE IF EXISTS "correction_undos" ADD COLUMN IF NOT EXISTS "leftAsIs" integer NOT NULL DEFAULT 0`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`ALTER TABLE IF EXISTS "correction_undos" DROP COLUMN IF EXISTS "leftAsIs"`);
	}
}
