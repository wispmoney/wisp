import {MigrationInterface, QueryRunner} from 'typeorm';

/**
 * The operator role, the launch counting marks on each account and the anonymous tally of deleted accounts. Every
 * existing account starts as no operator, counted, with no visit stored and not back in week 4.
 */
export class AddLaunchCounting20261202200000 implements MigrationInterface {
	name = 'AddLaunchCounting20261202200000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "isOperator" boolean NOT NULL DEFAULT false`,
		);
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "notCounted" boolean NOT NULL DEFAULT false`,
		);
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "lastVisitOn" date`);
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "backInWeekFour" boolean NOT NULL DEFAULT false`,
		);
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "account_tallies" (
				"id" uuid NOT NULL DEFAULT uuid_generate_v4(),
				"source" varchar(255) NOT NULL,
				"signUpWeek" date NOT NULL,
				"activationWeek" date,
				"backInWeekFour" boolean NOT NULL,
				"returning" boolean NOT NULL,
				CONSTRAINT "pk_account_tallies" PRIMARY KEY ("id")
			)`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`DROP TABLE IF EXISTS "account_tallies"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "backInWeekFour"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "lastVisitOn"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "notCounted"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "isOperator"`);
	}
}
