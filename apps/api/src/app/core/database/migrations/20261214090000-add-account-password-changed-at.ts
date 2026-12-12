import {MigrationInterface, QueryRunner} from 'typeorm';

/** When each account's password was last set; existing accounts start without a date, since it was never kept. */
export class AddAccountPasswordChangedAt20261214090000 implements MigrationInterface {
	name = 'AddAccountPasswordChangedAt20261214090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "passwordChangedAt" TIMESTAMP WITH TIME ZONE`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "passwordChangedAt"`);
	}
}
