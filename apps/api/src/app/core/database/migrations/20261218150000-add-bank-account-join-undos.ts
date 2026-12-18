import {MigrationInterface, QueryRunner} from 'typeorm';

/** The joins owners can undo and the transactions each one changed; both start empty. */
export class AddBankAccountJoinUndos20261218150000 implements MigrationInterface {
	name = 'AddBankAccountJoinUndos20261218150000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "bank_account_join_undos" (
				"id" uuid NOT NULL DEFAULT uuid_generate_v4(),
				"accountId" uuid NOT NULL,
				"importedBankAccountId" uuid NOT NULL,
				"syncedBankAccountId" uuid NOT NULL,
				"fingerprint" varchar(32),
				"before" jsonb,
				"undoneAt" TIMESTAMP WITH TIME ZONE,
				"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
				CONSTRAINT "pk_bank_account_join_undos" PRIMARY KEY ("id"),
				CONSTRAINT "fk_bank_account_join_undos_account" FOREIGN KEY ("accountId")
					REFERENCES "accounts" ("id") ON DELETE CASCADE
			)`);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_bank_account_join_undos_account" ON "bank_account_join_undos" ("accountId")`,
		);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_bank_account_join_undos_created" ON "bank_account_join_undos" ("createdAt")`,
		);
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "bank_account_join_undo_rows" (
				"undoId" uuid NOT NULL,
				"transactionId" uuid NOT NULL,
				"before" jsonb NOT NULL,
				"tagIds" uuid array NOT NULL,
				CONSTRAINT "pk_bank_account_join_undo_rows" PRIMARY KEY ("undoId", "transactionId"),
				CONSTRAINT "fk_bank_account_join_undo_rows_undo" FOREIGN KEY ("undoId")
					REFERENCES "bank_account_join_undos" ("id") ON DELETE CASCADE
			)`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP TABLE IF EXISTS "bank_account_join_undo_rows"`);
		await queryRunner.query(`DROP TABLE IF EXISTS "bank_account_join_undos"`);
	}
}
