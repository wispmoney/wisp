import type {BankImportSummary} from '@wisp/contracts';
import type {EntityManager} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';

import {BankImport} from './bank-import.entity';
import {type OpenRowCounts, countOpenRows} from './open-row-counts';
import {findOwnedAccounts, isFileAccount} from './owned-records';

export async function summarizeImports(
	manager: EntityManager,
	ownerId: Account['id'],
	records: readonly BankImport[],
	knownAccounts?: readonly BankAccount[],
): Promise<BankImportSummary[]> {
	const accounts = knownAccounts
		? new Map(knownAccounts.map((account) => [account.id, account]))
		: await findOwnedAccounts(
				manager,
				ownerId,
				records.flatMap(({bankAccountIds}) => bankAccountIds),
			);
	const importIds = records.map(({id}) => id);
	const removedWith = await findRemovedWithImports(manager, ownerId, importIds);
	const openRows = await countOpenRows(manager, ownerId, importIds);
	return records.map((record) =>
		toSummary(record, openRows.get(record.id)!, accounts, removedWith.get(record.id) ?? new Set()),
	);
}

export async function findRemovedWithImports(
	manager: EntityManager,
	ownerId: Account['id'],
	importIds: readonly BankImport['id'][],
): Promise<Map<BankImport['id'], Set<BankAccount['id']>>> {
	const removedWith = new Map<BankImport['id'], Set<BankAccount['id']>>();
	if (importIds.length === 0) return removedWith;
	const {rows} = await rawQuery<{importId: string; bankAccountId: string}>(
		manager,
		`SELECT DISTINCT bank_import."id" AS "importId", bank_account."id" AS "bankAccountId"
		FROM "bank_imports" bank_import
		CROSS JOIN LATERAL unnest(bank_import."bankAccountIds") named("id")
		JOIN "bank_accounts" bank_account ON bank_account."id" = named."id"
		JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			AND connection."provider" = $3
		WHERE bank_import."accountId" = $1 AND bank_import."id" = ANY($2::uuid[])
			AND ${ownedBankAccountSql('$1', 'bank_account."id"')}
			AND NOT EXISTS (
				SELECT 1 FROM "bank_transactions" row
				WHERE row."bankAccountId" = bank_account."id" AND row."importId" IS DISTINCT FROM bank_import."id"
			)
			AND NOT EXISTS (
				SELECT 1 FROM "bank_import_doubtful_rows" doubtful
				WHERE doubtful."bankAccountId" = bank_account."id" AND doubtful."resolution" IS NULL
					AND doubtful."importId" <> bank_import."id"
			)`,
		[ownerId, importIds, BANK_CONNECTION_PROVIDERS.FILE],
	);
	for (const {importId, bankAccountId} of rows) {
		removedWith.set(importId, (removedWith.get(importId) ?? new Set()).add(bankAccountId));
	}
	return removedWith;
}

function toSummary(
	record: BankImport,
	openRows: OpenRowCounts,
	accounts: ReadonlyMap<BankAccount['id'], BankAccount>,
	removedWith: ReadonlySet<BankAccount['id']>,
): BankImportSummary {
	const accountIds = [...new Set(record.bankAccountIds)];
	return {
		id: record.id,
		bankId: record.bankId,
		format: record.format,
		layout: record.layout,
		filesCount: record.filesCount,
		rowsParsed: record.rowsParsed,
		rowsAdded: record.rowsAdded,
		rowsAlreadyPresent: record.rowsAlreadyPresent,
		rowsMatchedByReference: record.rowsMatchedByReference,
		rowsMatchedByBalance: record.rowsMatchedByBalance,
		rowsMatchedByDate: record.rowsMatchedByDate,
		...openRows,
		dateFrom: record.dateFrom,
		dateTo: record.dateTo,
		accounts: accountIds.flatMap((id) => {
			const account = accounts.get(id);
			if (!account) return [];
			return [
				{
					id,
					name: account.name,
					currency: account.currency,
					created: record.createdBankAccountIds.includes(id),
					removedWithImport: removedWith.has(id),
				},
			];
		}),
		accountsWithoutBalance: accountIds.flatMap((id) => {
			const account = accounts.get(id);
			if (!account || !isFileAccount(account) || account.currentBalanceAmount !== null) return [];
			return [{id, name: account.name, currency: account.currency}];
		}),
		statementGaps: record.statementGaps,
		createdAt: record.createdAt.toISOString(),
	};
}
