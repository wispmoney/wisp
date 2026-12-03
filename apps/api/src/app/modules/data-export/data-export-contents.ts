import {EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {findExportedTransactions, toTransactionsCsv} from '@modules/banking/export/transactions-csv';

import {ZipEntry} from './zip-writer';

export const DATA_EXPORT_CSV_NAME = 'wisp-transactions.csv';
export const DATA_EXPORT_JSON_NAME = 'wisp-data.json';

/**
 * Everything the account holds that its owner gave or Wisp keeps for them, as files: the transactions CSV that imports
 * again, and a JSON of the account, its bank accounts, transactions with their categories, notes and tags, tags,
 * recurring payment choices, saved file layouts, imports, import reminder days and notification settings. Secrets (password, two-factor,
 * tokens, bank sessions) and Wisp's own bookkeeping are left out.
 */
export async function buildDataExport(
	manager: EntityManager,
	accountId: Account['id'],
	now: Date,
): Promise<ZipEntry[]> {
	const one = (sql: string) => manager.query<Record<string, unknown>[]>(sql, [accountId]);
	const [account] = await one(
		`SELECT "email", "name", "timeZone", "baseCurrency" AS "reportingCurrency", "aiCategorizationEnabled",
			"createdAt" FROM "accounts" WHERE "id" = $1`,
	);
	const transactions = await findExportedTransactions(manager.getRepository(BankTransaction), accountId);
	const contents = {
		exportedAt: now.toISOString(),
		account,
		bankAccounts: await one(
			`SELECT a."id", c."aspspName" AS "bank", c."aspspCountry" AS "country", a."name", a."alias", a."iban",
				a."currency", a."currentBalanceAmount" AS "balance", a."balanceUpdatedAt", a."isHidden" AS "hidden",
				c."provider" = 'file' AS "fromFiles", a."importReminderDay", a."createdAt"
			FROM "bank_accounts" a JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
			WHERE c."accountId" = $1 ORDER BY a."createdAt", a."id"`,
		),
		transactions: transactions.map(({id, bankAccountId, pending, ...transaction}) => ({
			id,
			bankAccountId,
			...transaction,
			status: pending ? 'pending' : 'booked',
		})),
		tags: await one(`SELECT "id", "name", "createdAt" FROM "tags" WHERE "accountId" = $1 ORDER BY lower("name")`),
		recurringPayments: {
			hidden: await one(
				`SELECT "seriesKey", "transactionIds", "createdAt" FROM "recurring_series_hides"
				WHERE "accountId" = $1 ORDER BY "createdAt"`,
			),
			unlinked: await one(
				`SELECT "olderTransactionIds", "newerTransactionIds", "createdAt" FROM "recurring_continuation_unlinks"
				WHERE "accountId" = $1 ORDER BY "createdAt"`,
			),
		},
		fileLayouts: await one(
			`SELECT "bankName", "bankId", "layout", "createdAt" FROM "bank_import_layouts"
			WHERE "accountId" = $1 ORDER BY "createdAt"`,
		),
		imports: await one(
			`SELECT "id", "format", "bankId", "layout", "filesCount", "rowsParsed", "rowsAdded", "dateFrom", "dateTo",
				"bankAccountIds", "undoneAt", "createdAt"
			FROM "bank_imports" WHERE "accountId" = $1 ORDER BY "createdAt"`,
		),
		notificationSettings: (await one(`SELECT * FROM "push_preferences" WHERE "accountId" = $1`)).map(
			({accountId: _accountId, ...preferences}) => preferences,
		),
	};
	return [
		{name: DATA_EXPORT_CSV_NAME, content: Buffer.from(toTransactionsCsv(transactions), 'utf8'), modifiedAt: now},
		{name: DATA_EXPORT_JSON_NAME, content: Buffer.from(JSON.stringify(contents, null, 2), 'utf8'), modifiedAt: now},
	];
}
