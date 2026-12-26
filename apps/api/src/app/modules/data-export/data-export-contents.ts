import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {type AccountBankColumns, columnsAccountBank, sqlAccountBankColumns} from '@modules/banking/bank-identity';
import {sqlHiddenAccount} from '@modules/banking/bank-transaction-row-rules';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {findExportedTransactions, toTransactionsCsv} from '@modules/banking/export/transactions-csv';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';
import {RecurringSeriesCancellation} from '@modules/banking/recurring/recurring-series-cancellation.entity';

import {ZipEntry} from './zip-writer';

type ExportedBankAccount = AccountBankColumns & Record<string, unknown>;

const DATA_EXPORT_CSV_NAME = 'wisp-transactions.csv';
const DATA_EXPORT_JSON_NAME = 'wisp-data.json';

export async function buildDataExport(
	dataSource: DataSource,
	accountId: Account['id'],
	now: Date,
): Promise<ZipEntry[]> {
	const owned = <Row = Record<string, unknown>>(table: string, columns: string[], order: string[]) => {
		const query = dataSource
			.createQueryBuilder()
			.select(columns.map((column) => `owned."${column}"`))
			.from(table, 'owned')
			.where('owned."accountId" = :accountId', {accountId});
		for (const column of order) query.addOrderBy(column);
		return query.getRawMany<Row>();
	};
	const [
		account,
		transactions,
		bankAccounts,
		tags,
		hidden,
		cancellations,
		unlinked,
		fileLayouts,
		imports,
		pushPreferences,
	] = await Promise.all([
		dataSource
			.createQueryBuilder()
			.select(['"email"', '"name"', '"timeZone"'])
			.addSelect('"baseCurrency"', 'reportingCurrency')
			.addSelect(['"aiCategorizationEnabled"', '"monthStartDay"', '"createdAt"'])
			.from('accounts', 'account')
			.where('account."id" = :accountId', {accountId})
			.getRawOne<Record<string, unknown>>(),
		findExportedTransactions(dataSource.getRepository(BankTransaction), accountId),
		dataSource
			.createQueryBuilder()
			.select(
				`a."id", ${sqlAccountBankColumns('a', 'c')}, c."aspspCountry" AS "country", a."name", a."alias", a."iban", a."currency", a."currentBalanceAmount" AS "balance", a."balanceUpdatedAt",
					${sqlHiddenAccount('a')} AS "hidden", c."provider" = 'file' AS "fromFiles", a."importReminderDay", a."createdAt"`,
			)
			.from('bank_accounts', 'a')
			.innerJoin('bank_connections', 'c', 'c."id" = a."bankConnectionId"')
			.where(ownedBankAccountSql(':accountId', 'a."id"'), {accountId})
			.orderBy('a."createdAt"')
			.addOrderBy('a."id"')
			.getRawMany<ExportedBankAccount>(),
		owned('tags', ['id', 'name', 'color', 'createdAt'], ['lower(owned."name")']),
		owned('recurring_series_hides', ['seriesKey', 'transactionIds', 'createdAt'], ['owned."createdAt"']),
		dataSource.getRepository(RecurringSeriesCancellation).find({
			select: {seriesKey: true, transactionIds: true, cancelledOn: true, createdAt: true},
			where: {accountId},
			order: {createdAt: 'ASC'},
		}),
		owned(
			'recurring_continuation_unlinks',
			['olderTransactionIds', 'newerTransactionIds', 'createdAt'],
			['owned."createdAt"'],
		),
		owned('bank_import_layouts', ['bankName', 'bankId', 'layout', 'createdAt'], ['owned."createdAt"']),
		owned(
			'bank_imports',
			[
				'id',
				'format',
				'bankId',
				'layout',
				'filesCount',
				'rowsParsed',
				'rowsAdded',
				'dateFrom',
				'dateTo',
				'bankAccountIds',
				'createdAt',
			],
			['owned."createdAt"'],
		),
		dataSource
			.createQueryBuilder()
			.select('*')
			.from('push_preferences', 'owned')
			.where('owned."accountId" = :accountId', {accountId})
			.getRawMany<Record<string, unknown>>(),
	]);
	const contents = {
		exportedAt: now.toISOString(),
		account,
		bankAccounts: bankAccounts.map((row) => {
			const {
				id,
				bankProvider,
				bankConnectionName,
				storedBankName,
				bankProviderAccountId,
				bankCurrency,
				...bankAccount
			} = row;
			return {id, bank: columnsAccountBank(row), ...bankAccount};
		}),
		transactions: transactions.map(({id, bankAccountId, pending, ...transaction}) => ({
			id,
			bankAccountId,
			...transaction,
			status: pending ? 'pending' : 'booked',
		})),
		tags,
		recurringPayments: {
			hidden,
			cancelled: cancellations.filter(({cancelledOn}) => cancelledOn !== null),
			goingOn: cancellations
				.filter(({cancelledOn}) => cancelledOn === null)
				.map(({cancelledOn: _cancelledOn, ...answer}) => answer),
			unlinked,
		},
		fileLayouts,
		imports,
		notificationSettings: pushPreferences.map(({accountId: _accountId, ...preferences}) => preferences),
	};
	return [
		{name: DATA_EXPORT_CSV_NAME, content: Buffer.from(toTransactionsCsv(transactions), 'utf8'), modifiedAt: now},
		{name: DATA_EXPORT_JSON_NAME, content: Buffer.from(JSON.stringify(contents, null, 2), 'utf8'), modifiedAt: now},
	];
}
