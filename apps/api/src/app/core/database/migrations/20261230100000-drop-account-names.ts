import {MigrationInterface, QueryRunner} from 'typeorm';

export class DropAccountNames20261230100000 implements MigrationInterface {
	name = 'DropAccountNames20261230100000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`ALTER TABLE IF EXISTS "accounts" DROP COLUMN IF EXISTS "name"`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			`ALTER TABLE IF EXISTS "accounts" ADD COLUMN IF NOT EXISTS "name" varchar(255) NOT NULL DEFAULT ''`,
		);
	}
}
