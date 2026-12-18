import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddAccountPasswordChangedAt20261214090000 implements MigrationInterface {
	name = 'AddAccountPasswordChangedAt20261214090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "passwordChangedAt" TIMESTAMP WITH TIME ZONE`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "passwordChangedAt"`);
	}
}
