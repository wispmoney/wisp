import {MigrationInterface, QueryRunner} from 'typeorm';

/** One row per billed model call, with its counts and cost; earlier calls were only logged, so it starts empty. */
export class AddAiUsageRecords20261202230000 implements MigrationInterface {
	name = 'AddAiUsageRecords20261202230000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "ai_usage_records" (
				"id" uuid NOT NULL DEFAULT uuid_generate_v4(),
				"accountId" uuid,
				"kind" varchar(32) NOT NULL,
				"model" varchar(128) NOT NULL,
				"inputTokens" integer NOT NULL,
				"cacheReadTokens" integer NOT NULL,
				"cacheWriteTokens" integer NOT NULL,
				"outputTokens" integer NOT NULL,
				"searches" integer NOT NULL,
				"costUsd" numeric(14,9),
				"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
				CONSTRAINT "pk_ai_usage_records" PRIMARY KEY ("id"),
				CONSTRAINT "fk_ai_usage_records_account" FOREIGN KEY ("accountId")
					REFERENCES "accounts"("id") ON DELETE SET NULL
			)`);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_ai_usage_records_created" ON "ai_usage_records" ("createdAt")`,
		);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_ai_usage_records_account_created" ON "ai_usage_records" ("accountId", "createdAt")`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP TABLE IF EXISTS "ai_usage_records"`);
	}
}
