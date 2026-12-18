import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {findExportedTransactions, toTransactionsCsv} from '@modules/banking/export/transactions-csv';

import {ZipEntry} from './zip-writer';

const DATA_EXPORT_CSV_NAME = 'wisp-transactions.csv';
const DATA_EXPORT_JSON_NAME = 'wisp-data.json';

/**
 * Everything the account holds that its owner gave or Wisp keeps for them, as files: the transactions CSV that imports
 * again, and a JSON of the account, its bank accounts, transactions with their categories, notes and tags, tags,
 * recurring payment choices, saved file layouts, imports, import reminder days and notification settings. Secrets (password, two-factor,
 * tokens, bank sessions) and Wisp's own bookkeeping are left out.
 */
export async function buildDataExport(
	dataSource: DataSource,
	accountId: Account['id'],
	now: Date,
): Promise<ZipEntry[]> {
	const one = (sql: string) => dataSource.query<Record<string, unknown>[]>(sql, [accountId]);
	const [[account], transactions, bankAccounts, tags, hidden, unlinked, fileLayouts, imports, pushPreferences] =
		await Promise.all([
			one(
				`SELECT "email", "name", "timeZone", "baseCurrency" AS "reportingCurrency", "aiCategorizationEnabled",
					"monthStartDay", "createdAt" FROM "accounts" WHERE "id" = $1`,
			),
			findExportedTransactions(dataSource.getRepository(BankTransaction), accountId),
			one(
				`SELECT a."id", c."aspspName" AS "bank", c."aspspCountry" AS "country", a."name", a."alias", a."iban",
					a."currency", a."currentBalanceAmount" AS "balance", a."balanceUpdatedAt", a."isHidden" AS "hidden",
					c."provider" = 'file' AS "fromFiles", a."importReminderDay", a."createdAt"
				FROM "bank_accounts" a JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
				WHERE c."accountId" = $1 ORDER BY a."createdAt", a."id"`,
			),
			one(`SELECT "id", "name", "color", "createdAt" FROM "tags" WHERE "accountId" = $1 ORDER BY lower("name")`),
			one(
				`SELECT "seriesKey", "transactionIds", "createdAt" FROM "recurring_series_hides"
				WHERE "accountId" = $1 ORDER BY "createdAt"`,
			),
			one(
				`SELECT "olderTransactionIds", "newerTransactionIds", "createdAt" FROM "recurring_continuation_unlinks"
				WHERE "accountId" = $1 ORDER BY "createdAt"`,
			),
			one(
				`SELECT "bankName", "bankId", "layout", "createdAt" FROM "bank_import_layouts"
				WHERE "accountId" = $1 ORDER BY "createdAt"`,
			),
			one(
				`SELECT "id", "format", "bankId", "layout", "filesCount", "rowsParsed", "rowsAdded", "dateFrom", "dateTo",
					"bankAccountIds", "createdAt"
				FROM "bank_imports" WHERE "accountId" = $1 ORDER BY "createdAt"`,
			),
			one(`SELECT * FROM "push_preferences" WHERE "accountId" = $1`),
		]);
	const contents = {
		exportedAt: now.toISOString(),
		account,
		bankAccounts,
		transactions: transactions.map(({id, bankAccountId, pending, ...transaction}) => ({
			id,
			bankAccountId,
			...transaction,
			status: pending ? 'pending' : 'booked',
		})),
		tags,
		recurringPayments: {hidden, unlinked},
		fileLayouts,
		imports,
		notificationSettings: pushPreferences.map(({accountId: _accountId, ...preferences}) => preferences),
	};
	return [
		{name: DATA_EXPORT_CSV_NAME, content: Buffer.from(toTransactionsCsv(transactions), 'utf8'), modifiedAt: now},
		{name: DATA_EXPORT_JSON_NAME, content: Buffer.from(JSON.stringify(contents, null, 2), 'utf8'), modifiedAt: now},
	];
}
