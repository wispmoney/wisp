import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {accountBank} from '@modules/banking/bank-identity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {findExportedTransactions, toTransactionsCsv} from '@modules/banking/export/transactions-csv';

import {ZipEntry} from './zip-writer';

type ExportedBankAccount = Pick<BankAccount, 'id' | 'bankName' | 'providerAccountId' | 'currency'> &
	Pick<BankConnection, 'provider' | 'aspspName'> &
	Record<string, unknown>;

const DATA_EXPORT_CSV_NAME = 'wisp-transactions.csv';
const DATA_EXPORT_JSON_NAME = 'wisp-data.json';

export async function buildDataExport(
	dataSource: DataSource,
	accountId: Account['id'],
	now: Date,
): Promise<ZipEntry[]> {
	const one = <Row = Record<string, unknown>>(sql: string) => dataSource.query<Row[]>(sql, [accountId]);
	const [[account], transactions, bankAccounts, tags, hidden, unlinked, fileLayouts, imports, pushPreferences] =
		await Promise.all([
			one(
				`SELECT "email", "name", "timeZone", "baseCurrency" AS "reportingCurrency", "aiCategorizationEnabled",
					"monthStartDay", "createdAt" FROM "accounts" WHERE "id" = $1`,
			),
			findExportedTransactions(dataSource.getRepository(BankTransaction), accountId),
			one<ExportedBankAccount>(
				`SELECT a."id", c."provider", c."aspspName", a."bankName", a."providerAccountId", c."aspspCountry" AS "country",
					a."name", a."alias", a."iban", a."currency", a."currentBalanceAmount" AS "balance", a."balanceUpdatedAt",
					a."isHidden" AS "hidden", c."provider" = 'file' AS "fromFiles", a."importReminderDay", a."createdAt"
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
		bankAccounts: bankAccounts.map(({id, provider, aspspName, bankName, providerAccountId, ...bankAccount}) => ({
			id,
			bank: accountBank({
				bankName,
				providerAccountId,
				currency: bankAccount.currency,
				bankConnection: {provider, aspspName},
			}),
			...bankAccount,
		})),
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
