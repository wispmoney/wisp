import {MigrationInterface, QueryRunner} from 'typeorm';

/**
 * Both columns are nullable without a default, so adding them rewrites no rows, and the previous version runs on the
 * table unchanged. Logos stored before get their colour from a background job, not here.
 */
export class AddMerchantLogoColor20261214090000 implements MigrationInterface {
	name = 'AddMerchantLogoColor20261214090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('merchant_logos'))) return;
		await queryRunner.query(
			`ALTER TABLE "merchant_logos"
				ADD COLUMN IF NOT EXISTS "mainColor" varchar(7),
				ADD COLUMN IF NOT EXISTS "mainColorVersion" varchar(64)`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('merchant_logos'))) return;
		await queryRunner.query(
			`ALTER TABLE "merchant_logos"
				DROP COLUMN IF EXISTS "mainColor",
				DROP COLUMN IF EXISTS "mainColorVersion"`,
		);
	}
}
