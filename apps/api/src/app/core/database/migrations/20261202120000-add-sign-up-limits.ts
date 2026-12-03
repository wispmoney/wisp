import {MigrationInterface, QueryRunner} from 'typeorm';

/**
 * The sign-up source tag on accounts, the operator settings row (the daily sign-up limit and the support banner) and
 * the per-day count. The settings row is inserted here because the app only reads it.
 */
export class AddSignUpLimits20261202120000 implements MigrationInterface {
	name = 'AddSignUpLimits20261202120000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "signUpRef" character varying(64)`);
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "signUpReferrer" character varying(255)`,
		);
		await queryRunner.query(
			`CREATE TABLE IF NOT EXISTS "operator_settings" (
				"id" smallint NOT NULL DEFAULT '1'::smallint,
				"signUpDailyLimit" integer NOT NULL DEFAULT 100,
				"supportBanner" text NOT NULL DEFAULT '',
				"updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
				CONSTRAINT "chk_operator_settings_single_row" CHECK ("id" = 1),
				CONSTRAINT "pk_operator_settings" PRIMARY KEY ("id")
			)`,
		);
		await queryRunner.query(`INSERT INTO "operator_settings" ("id") VALUES (1) ON CONFLICT DO NOTHING`);
		await queryRunner.query(
			`CREATE TABLE IF NOT EXISTS "sign_up_days" (
				"day" date NOT NULL,
				"count" integer NOT NULL,
				CONSTRAINT "pk_sign_up_days" PRIMARY KEY ("day")
			)`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP TABLE IF EXISTS "sign_up_days"`);
		await queryRunner.query(`DROP TABLE IF EXISTS "operator_settings"`);
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "signUpReferrer"`);
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "signUpRef"`);
	}
}
