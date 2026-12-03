import {MigrationInterface, QueryRunner} from 'typeorm';

/** The log of the operator's control changes; no control could be changed before, so it starts empty. */
export class AddOperatorChanges20261205120000 implements MigrationInterface {
	name = 'AddOperatorChanges20261205120000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "operator_changes" (
				"id" uuid NOT NULL DEFAULT uuid_generate_v4(),
				"operatorId" uuid,
				"control" varchar(32) NOT NULL,
				"value" text NOT NULL,
				"accountId" uuid,
				"createdAt" timestamptz NOT NULL DEFAULT now(),
				CONSTRAINT "pk_operator_changes" PRIMARY KEY ("id"),
				CONSTRAINT "fk_operator_changes_operator" FOREIGN KEY ("operatorId") REFERENCES "accounts"("id") ON DELETE SET NULL,
				CONSTRAINT "fk_operator_changes_account" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE SET NULL
			)`);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_operator_changes_created" ON "operator_changes" ("createdAt")`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP TABLE IF EXISTS "operator_changes"`);
	}
}
