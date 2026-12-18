import {MigrationInterface, QueryRunner} from 'typeorm';

const CONSTRAINT_NAME = 'chk_accounts_month_start_day';

/**
 * Every account starts its months on the 1st. A constant default adds the column without rewriting rows, and the
 * previous version runs on the table unchanged.
 */
export class AddAccountMonthStartDay20261218130000 implements MigrationInterface {
	name = 'AddAccountMonthStartDay20261218130000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "monthStartDay" smallint NOT NULL DEFAULT '1'`,
		);
		if (await hasConstraint(queryRunner)) return;
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD CONSTRAINT "${CONSTRAINT_NAME}" CHECK ("monthStartDay" BETWEEN 1 AND 31)`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" DROP CONSTRAINT IF EXISTS "${CONSTRAINT_NAME}"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "monthStartDay"`);
	}
}

async function hasConstraint(queryRunner: QueryRunner): Promise<boolean> {
	const [{exists}] = (await queryRunner.query(
		`SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = $1 AND conrelid = 'accounts'::regclass) AS "exists"`,
		[CONSTRAINT_NAME],
	)) as Array<{exists: boolean}>;
	return exists;
}
