import {MigrationInterface, QueryRunner} from 'typeorm';

// Both columns are nullable without a default, so adding them rewrites no rows.
export class AddMerchantLogoColor20261215090000 implements MigrationInterface {
	name = 'AddMerchantLogoColor20261215090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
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
