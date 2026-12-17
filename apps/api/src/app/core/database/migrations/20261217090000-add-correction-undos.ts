import {MigrationInterface, QueryRunner} from 'typeorm';

/** The corrections owners can undo and the rows each one changed; both start empty. */
export class AddCorrectionUndos20261217090000 implements MigrationInterface {
	name = 'AddCorrectionUndos20261217090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts')) || !(await queryRunner.hasTable('bank_transactions'))) return;
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "correction_undos" (
				"id" uuid NOT NULL DEFAULT uuid_generate_v4(),
				"accountId" uuid NOT NULL,
				"correction" jsonb,
				"changed" integer NOT NULL DEFAULT 0,
				"restored" integer,
				"replacedAt" TIMESTAMP WITH TIME ZONE,
				"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
				CONSTRAINT "pk_correction_undos" PRIMARY KEY ("id"),
				CONSTRAINT "fk_correction_undos_account" FOREIGN KEY ("accountId")
					REFERENCES "accounts" ("id") ON DELETE CASCADE
			)`);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_correction_undos_account" ON "correction_undos" ("accountId")`,
		);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_correction_undos_created" ON "correction_undos" ("createdAt")`,
		);
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "correction_undo_rows" (
				"undoId" uuid NOT NULL,
				"transactionId" uuid NOT NULL,
				"role" varchar(16),
				"category" varchar(64),
				"inputHash" varchar(64),
				"before" jsonb,
				CONSTRAINT "pk_correction_undo_rows" PRIMARY KEY ("undoId", "transactionId"),
				CONSTRAINT "fk_correction_undo_rows_undo" FOREIGN KEY ("undoId")
					REFERENCES "correction_undos" ("id") ON DELETE CASCADE,
				CONSTRAINT "fk_correction_undo_rows_transaction" FOREIGN KEY ("transactionId")
					REFERENCES "bank_transactions" ("id") ON DELETE CASCADE
			)`);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_correction_undo_rows_transaction" ON "correction_undo_rows" ("transactionId")`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP TABLE IF EXISTS "correction_undo_rows"`);
		await queryRunner.query(`DROP TABLE IF EXISTS "correction_undos"`);
	}
}
