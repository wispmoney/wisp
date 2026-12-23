import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddMerchantSiteChecks20261222210000 implements MigrationInterface {
	name = 'AddMerchantSiteChecks20261222210000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('merchant_logos'))) return;
		await queryRunner.query(
			`ALTER TABLE "merchants"
				ADD COLUMN IF NOT EXISTS "siteVerdict" character varying(16),
				ADD COLUMN IF NOT EXISTS "checkedSiteTextVersion" character varying(64)`,
		);
		await queryRunner.query(
			`ALTER TABLE "merchant_logos"
				ADD COLUMN IF NOT EXISTS "siteDescription" text,
				ADD COLUMN IF NOT EXISTS "siteLanguage" character varying(35),
				ADD COLUMN IF NOT EXISTS "siteTextVersion" character varying(64),
				DROP COLUMN IF EXISTS "textNamesDomain"`,
		);
		await queryRunner.query(
			`UPDATE "merchants" SET "attempts" = 0
			WHERE "status" = 'IDENTIFIED' AND "checkedSiteTextVersion" IS NULL AND "attempts" > 0`,
		);
		await queryRunner.query(
			`UPDATE "merchant_logos" SET "retryAfter" = now()
			WHERE "status" = 'READY' AND "siteTextVersion" IS NULL AND "retryAfter" > now()`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			`ALTER TABLE IF EXISTS "merchant_logos"
				DROP COLUMN IF EXISTS "siteDescription",
				DROP COLUMN IF EXISTS "siteLanguage",
				DROP COLUMN IF EXISTS "siteTextVersion",
				ADD COLUMN IF NOT EXISTS "textNamesDomain" boolean NOT NULL DEFAULT false`,
		);
		await queryRunner.query(
			`ALTER TABLE IF EXISTS "merchants"
				DROP COLUMN IF EXISTS "siteVerdict",
				DROP COLUMN IF EXISTS "checkedSiteTextVersion"`,
		);
	}
}
