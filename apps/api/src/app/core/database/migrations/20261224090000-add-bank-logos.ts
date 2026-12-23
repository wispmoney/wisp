import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddBankLogos20261224090000 implements MigrationInterface {
	name = 'AddBankLogos20261224090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_connections'))) return;
		await queryRunner.query(
			`CREATE TABLE IF NOT EXISTS "bank_logos" (
				"country" character varying(2) NOT NULL,
				"name" character varying(512) NOT NULL,
				"image" bytea NOT NULL,
				"converter" character varying(16) NOT NULL,
				"sourceHash" character varying(64) NOT NULL,
				"checkedAt" timestamptz NOT NULL,
				CONSTRAINT "pk_bank_logos" PRIMARY KEY ("country", "name")
			)`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('DROP TABLE IF EXISTS "bank_logos"');
	}
}
