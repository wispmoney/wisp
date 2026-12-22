import {MigrationInterface, QueryRunner} from 'typeorm';

const LINK_PREVIEW_HEIGHT_RANGE = [600, 630];

export class AddMerchantLogoTextNamesDomain20261222180000 implements MigrationInterface {
	name = 'AddMerchantLogoTextNamesDomain20261222180000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('merchant_logos'))) return;
		await queryRunner.query(
			`ALTER TABLE "merchant_logos" ADD COLUMN IF NOT EXISTS "textNamesDomain" boolean NOT NULL DEFAULT false`,
		);
		await queryRunner.query(
			`UPDATE "merchant_logos" logo SET "retryAfter" = now()
			WHERE logo."status" = 'READY' AND logo."retryAfter" > now() AND (
				logo."sourceSize" BETWEEN $1 AND $2
				OR (logo."homepageLoaded" AND jsonb_array_length(logo."siteNames") > 0 AND NOT EXISTS (
					SELECT 1 FROM jsonb_array_elements_text(logo."siteNames") AS site(name)
					WHERE strpos(
						regexp_replace(lower(site.name), '[^[:alnum:]]', '', 'g'),
						replace(split_part(logo."domain", '.', 1), '-', '')
					) > 0
				))
			)`,
			LINK_PREVIEW_HEIGHT_RANGE,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`ALTER TABLE IF EXISTS "merchant_logos" DROP COLUMN IF EXISTS "textNamesDomain"`);
	}
}
