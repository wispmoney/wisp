import {NotFoundException} from '@nestjs/common';
import type {BankTransactionBulkSelection, BankTransactionFilter} from '@wisp/contracts';
import {EntityManager} from 'typeorm';

import {invalidRequest} from '@core/errors/wisp-error';
import {Account} from '@modules/account/account.entity';

import {BANKING_TRANSACTION_NOT_FOUND} from '../api/constants/banking-messages.constants';
import {BankTransaction} from '../bank-transaction.entity';
import type {RecurringSeriesService} from '../recurring/recurring-series.service';
import {applyBankTransactionFilters, createOwnerScopedQuery} from './bank-transaction-filters';

export type BulkSelection = {transactionIds: readonly string[]} | {filter: BankTransactionFilter};

export function toBulkSelection({transactionIds, filter}: BankTransactionBulkSelection): BulkSelection {
	if (transactionIds && !filter) return {transactionIds};
	if (filter && !transactionIds) return {filter};
	throw invalidRequest([{field: 'transactionIds', rule: 'Send either transactionIds or filter'}]);
}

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
	if (namesSeriesWithoutPayments(selection)) throw new NotFoundException(BANKING_TRANSACTION_NOT_FOUND);
	const query = ownedTransactionsQuery(manager, accountId);
	applyBankTransactionFilters(query, selection.filter, selection.recurringIds);
	const transactions = await query.getMany();
	if (transactions.length === 0) throw new NotFoundException(BANKING_TRANSACTION_NOT_FOUND);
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
	if (transactions.length !== ids.length) throw new NotFoundException(BANKING_TRANSACTION_NOT_FOUND);
	return transactions;
}
