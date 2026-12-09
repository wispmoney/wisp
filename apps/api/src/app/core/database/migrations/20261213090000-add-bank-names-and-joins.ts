import {BANK_LIST} from '@wisp/contracts';
import {MigrationInterface, QueryRunner} from 'typeorm';

import {CSV_LAYOUTS} from '@modules/file-import/parsers/csv-layouts';
import {FORMAT_BANKS} from '@modules/file-import/parsers/parse-result';

/**
 * Adds how each account's bank is spelled, the pairs of accounts an owner kept apart (none yet), and each import's
 * last booking day per account.
 *
 * The spelling of a name identity comes from, in order: the account's own connection when it syncs; the owner's
 * synced connections, the built-in banks and readers, and the owner's saved layouts that name the same bank; else the
 * identity's own key. A BIC or no identity gets none. An import of several accounts gets each one's last day from its
 * rows still recorded under it; the others keep the import's own last day.
 */
export class AddBankNamesAndJoins20261213090000 implements MigrationInterface {
	name = 'AddBankNamesAndJoins20261213090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('bank_accounts'))) return;
		if (!(await queryRunner.hasColumn('bank_accounts', 'bankName'))) {
			await queryRunner.query(`ALTER TABLE "bank_accounts" ADD "bankName" character varying(255)`);
		}
		await fillBankNames(queryRunner);

		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "bank_account_kept_apart" (
				"importedBankAccountId" uuid NOT NULL,
				"syncedBankAccountId" uuid NOT NULL,
				"accountId" uuid NOT NULL,
				"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
				CONSTRAINT "pk_bank_account_kept_apart" PRIMARY KEY ("importedBankAccountId", "syncedBankAccountId"),
				CONSTRAINT "fk_bank_account_kept_apart_account" FOREIGN KEY ("accountId")
					REFERENCES "accounts"("id") ON DELETE CASCADE,
				CONSTRAINT "fk_bank_account_kept_apart_imported" FOREIGN KEY ("importedBankAccountId")
					REFERENCES "bank_accounts"("id") ON DELETE CASCADE,
				CONSTRAINT "fk_bank_account_kept_apart_synced" FOREIGN KEY ("syncedBankAccountId")
					REFERENCES "bank_accounts"("id") ON DELETE CASCADE
			)`);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_bank_account_kept_apart_account" ON "bank_account_kept_apart" ("accountId")`,
		);

		if (!(await queryRunner.hasTable('bank_imports'))) return;
		if (!(await queryRunner.hasColumn('bank_imports', 'accountLastDays'))) {
			await queryRunner.query(
				`ALTER TABLE "bank_imports" ADD "accountLastDays" jsonb NOT NULL DEFAULT '[]'::jsonb`,
			);
		}
		await queryRunner.query(`
			UPDATE "bank_imports" bank_import SET "accountLastDays" = (
				SELECT jsonb_agg(
					jsonb_build_object('bankAccountId', last_day."bankAccountId", 'date', last_day."date")
					ORDER BY last_day."bankAccountId"
				)
				FROM (
					SELECT row."bankAccountId", to_char(MAX(row."bookingDate"), 'YYYY-MM-DD') AS "date"
					FROM "bank_transactions" row
					WHERE row."importId" = bank_import."id" AND row."bookingDate" IS NOT NULL
					GROUP BY row."bankAccountId"
				) last_day
			)
			WHERE cardinality(bank_import."bankAccountIds") > 1 AND bank_import."accountLastDays" = '[]'::jsonb
				AND EXISTS (
					SELECT 1 FROM "bank_transactions" row
					WHERE row."importId" = bank_import."id" AND row."bookingDate" IS NOT NULL
				)`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP TABLE IF EXISTS "bank_account_kept_apart"`);
		if (await queryRunner.hasTable('bank_imports')) {
			await queryRunner.query(`ALTER TABLE "bank_imports" DROP COLUMN IF EXISTS "accountLastDays"`);
		}
		if (await queryRunner.hasTable('bank_accounts')) {
			await queryRunner.query(`ALTER TABLE "bank_accounts" DROP COLUMN IF EXISTS "bankName"`);
		}
	}
}

/** As `bankNameSpelling` and `bankNameKey` in `@wisp/contracts`, copied so this migration keeps its output. */
function spelling(name: string): string {
	return name.trim().replace(/\s+/g, ' ');
}

function key(name: string): string {
	return spelling(name).toLowerCase();
}

async function fillBankNames(queryRunner: QueryRunner): Promise<void> {
	const accounts = (await queryRunner.query(
		`SELECT bank_account."id", bank_account."bankIdentity", connection."provider", connection."aspspName",
			connection."accountId"
		FROM "bank_accounts" bank_account
		JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
		WHERE bank_account."bankIdentity" LIKE 'name:%' AND bank_account."bankName" IS NULL
		ORDER BY bank_account."id"`,
	)) as Array<{id: string; bankIdentity: string; provider: string; aspspName: string; accountId: string}>;
	if (accounts.length === 0) return;

	const connections = (await queryRunner.query(
		`SELECT "accountId", "aspspName" FROM "bank_connections" WHERE "provider" <> 'file' ORDER BY "createdAt", "id"`,
	)) as Array<{accountId: string; aspspName: string}>;
	const layouts = (await queryRunner.hasTable('bank_import_layouts'))
		? ((await queryRunner.query(
				`SELECT "accountId", "bankName" FROM "bank_import_layouts" WHERE "bankName" IS NOT NULL
				ORDER BY "createdAt", "id"`,
			)) as Array<{accountId: string; bankName: string}>)
		: [];
	const builtIn = new Map<string, string>();
	for (const name of [
		...BANK_LIST.map((bank) => bank.name),
		...CSV_LAYOUTS.map((layout) => layout.bank),
		...Object.values(FORMAT_BANKS),
	]) {
		if (name?.trim() && !builtIn.has(key(name))) builtIn.set(key(name), spelling(name));
	}
	const owned = (rows: Array<{accountId: string; name: string}>, ownerId: string, bank: string) =>
		rows.find((row) => row.accountId === ownerId && row.name.trim() && key(row.name) === bank)?.name;

	for (const account of accounts) {
		const bank = account.bankIdentity.slice('name:'.length);
		const name =
			account.provider !== 'file'
				? account.aspspName
				: (owned(
						connections.map(({accountId, aspspName}) => ({accountId, name: aspspName})),
						account.accountId,
						bank,
					) ??
					builtIn.get(bank) ??
					owned(
						layouts.map(({accountId, bankName}) => ({accountId, name: bankName})),
						account.accountId,
						bank,
					) ??
					bank);
		await queryRunner.query(`UPDATE "bank_accounts" SET "bankName" = $2 WHERE "id" = $1 AND "bankName" IS NULL`, [
			account.id,
			spelling(name),
		]);
	}
}
