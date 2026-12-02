import {MigrationInterface, QueryRunner} from 'typeorm';

/** Real-user speed samples from the web app; nothing was measured before, so it starts empty. */
export class AddWebVitalSamples20261204100000 implements MigrationInterface {
	name = 'AddWebVitalSamples20261204100000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "web_vital_samples" (
				"id" uuid NOT NULL DEFAULT uuid_generate_v4(),
				"route" varchar(200) NOT NULL,
				"metric" varchar(8) NOT NULL,
				"value" double precision NOT NULL,
				"day" date NOT NULL,
				CONSTRAINT "pk_web_vital_samples" PRIMARY KEY ("id")
			)`);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_web_vital_samples_day" ON "web_vital_samples" ("day")`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP TABLE IF EXISTS "web_vital_samples"`);
	}
}
