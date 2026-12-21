import type {BankTransactionBulkSelection, BankTransactionFilter} from '@wisp/contracts';
import {EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../bank-transaction.entity';
import {transactionNotFound} from '../errors/banking-errors';
import type {RecurringSeriesService} from '../recurring/recurring-series.service';
import {applyBankTransactionFilters, createOwnerScopedQuery} from './bank-transaction-filters';

export type BulkSelection = {transactionIds: readonly string[]} | {filter: BankTransactionFilter};

export const toBulkSelection = ({transactionIds, filter}: BankTransactionBulkSelection): BulkSelection =>
	transactionIds ? {transactionIds} : {filter: filter!};

export type ResolvedBulkSelection =
	{transactionIds: readonly string[]} | {filter: BankTransactionFilter; recurringIds: readonly string[] | undefined};

export async function resolveBulkSelection(
	recurringSeriesService: Pick<RecurringSeriesService, 'findTransactionIds'>,
	accountId: Account['id'],
	selection: BulkSelection,
): Promise<ResolvedBulkSelection> {
	if ('transactionIds' in selection) return selection;
	const seriesKey = selection.filter.recurringSeriesKey;
	const recurringIds = seriesKey ? await recurringSeriesService.findTransactionIds(accountId, seriesKey) : undefined;
	return {filter: selection.filter, recurringIds};
}

export async function findSelectedTransactions(
	manager: EntityManager,
	accountId: Account['id'],
	selection: ResolvedBulkSelection,
): Promise<BankTransaction[]> {
	if ('transactionIds' in selection) return findOwnedTransactions(manager, accountId, selection.transactionIds);
	if (namesSeriesWithoutPayments(selection)) throw transactionNotFound();
	const query = ownedTransactionsQuery(manager, accountId);
	applyBankTransactionFilters(query, selection.filter, selection.recurringIds);
	const transactions = await query.getMany();
	if (transactions.length === 0) throw transactionNotFound();
	return transactions;
}

function namesSeriesWithoutPayments({recurringIds}: {recurringIds: readonly string[] | undefined}): boolean {
	return recurringIds !== undefined && recurringIds.length === 0;
}

function ownedTransactionsQuery(manager: EntityManager, accountId: Account['id']) {
	return createOwnerScopedQuery(manager.getRepository(BankTransaction), accountId).addSelect([
		'bankAccount',
		'connection',
	]);
}

async function findOwnedTransactions(
	manager: EntityManager,
	accountId: Account['id'],
	transactionIds: readonly string[],
): Promise<BankTransaction[]> {
	const ids = [...new Set(transactionIds)];
	const transactions = await ownedTransactionsQuery(manager, accountId)
		.andWhere('transaction.id IN (:...ids)', {ids})
		.getMany();
	if (transactions.length !== ids.length) throw transactionNotFound();
	return transactions;
}
