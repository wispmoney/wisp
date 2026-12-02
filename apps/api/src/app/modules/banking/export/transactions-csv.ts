import {BANK_TRANSACTION_CATEGORY_DEFINITIONS} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import type {BankTransactionFilterQueryDto} from '../api/dtos/bank-transaction-query.dto';
import type {BankTransaction} from '../bank-transaction.entity';
import {normalizeIban} from '../own-transfer/iban';
import {applyBankTransactionFilters, createOwnerScopedQuery} from '../services/bank-transaction-filters';
import {WISP_EXPORT_HEADER} from './wisp-export-header';

/** One of the owner's transactions as the export writes it. */
export type ExportedTransaction = {
	id: string;
	bankAccountId: string;
	bookingDate: string | null;
	valueDate: string | null;
	transactionDate: string | null;
	date: string | null;
	account: string;
	accountIban: string | null;
	currency: string;
	amount: string;
	pending: boolean;
	counterpartyName: string | null;
	counterpartyIban: string | null;
	description: string;
	category: string | null;
	categorySource: string | null;
	leftOutOfTotals: boolean;
	note: string | null;
	tags: string[];
};

type ExportRaw = {
	id: string;
	bankAccountId: string;
	bookingDate: string | null;
	valueDate: string | null;
	transactionDate: string | null;
	date: string | null;
	accountName: string | null;
	bankName: string;
	accountIban: string | null;
	currency: string;
	amount: string;
	transactionStatus: string | null;
	counterpartyName: string | null;
	counterpartyIban: string | null;
	displayDescription: string;
	category: string | null;
	categorySource: string | null;
	leftOutOfTotals: boolean;
	note: string | null;
	tags: string[] | null;
};

/**
 * The owner's transactions the filter matches (all of them without one), oldest first, as a statement lists them.
 * `recurringTransactionIds` narrows them as the Transactions list's recurring filter does.
 */
export async function findExportedTransactions(
	repository: Repository<BankTransaction>,
	accountId: Account['id'],
	filter?: BankTransactionFilterQueryDto,
	recurringTransactionIds?: readonly string[],
): Promise<ExportedTransaction[]> {
	const query = createOwnerScopedQuery(repository, accountId);
	applyBankTransactionFilters(query, filter, recurringTransactionIds);
	const rows = await query
		.select('transaction.id', 'id')
		.addSelect('transaction.bankAccountId', 'bankAccountId')
		.addSelect(`to_char(transaction.bookingDate, 'YYYY-MM-DD')`, 'bookingDate')
		.addSelect(`to_char(transaction.valueDate, 'YYYY-MM-DD')`, 'valueDate')
		.addSelect(`to_char(transaction.transactionDate, 'YYYY-MM-DD')`, 'transactionDate')
		.addSelect(`to_char(transaction.date, 'YYYY-MM-DD')`, 'date')
		.addSelect('bankAccount.name', 'accountName')
		.addSelect('connection.aspspName', 'bankName')
		.addSelect('bankAccount.iban', 'accountIban')
		.addSelect('transaction.currency', 'currency')
		.addSelect('transaction.amount', 'amount')
		.addSelect('transaction.transactionStatus', 'transactionStatus')
		.addSelect('transaction.counterpartyName', 'counterpartyName')
		.addSelect('transaction.counterpartyIban', 'counterpartyIban')
		.addSelect('transaction.displayDescription', 'displayDescription')
		.addSelect('transaction.category', 'category')
		.addSelect('transaction.categorySource', 'categorySource')
		.addSelect('transaction.leftOutOfTotals', 'leftOutOfTotals')
		.addSelect('transaction.note', 'note')
		.addSelect(
			`ARRAY(SELECT tag."name" FROM "bank_transaction_tags" tagged JOIN "tags" tag ON tag."id" = tagged."tagId"
				WHERE tagged."transactionId" = "transaction"."id" AND tag."accountId" = connection."accountId"
				ORDER BY lower(tag."name"))`,
			'tags',
		)
		.orderBy('transaction.date', 'ASC', 'NULLS FIRST')
		.addOrderBy('transaction.bookingDate', 'ASC', 'NULLS FIRST')
		.addOrderBy('transaction.createdAt', 'ASC')
		.addOrderBy('transaction.id', 'ASC')
		.getRawMany<ExportRaw>();
	return rows.map((row) => ({
		id: row.id,
		bankAccountId: row.bankAccountId,
		bookingDate: row.bookingDate,
		valueDate: row.valueDate,
		transactionDate: row.transactionDate,
		date: row.date,
		account: row.accountName?.trim() || row.bankName,
		accountIban: normalizeIban(row.accountIban),
		currency: row.currency,
		amount: plainAmount(row.amount),
		pending: row.transactionStatus === 'PDNG',
		counterpartyName: row.counterpartyName,
		counterpartyIban: normalizeIban(row.counterpartyIban),
		description: row.displayDescription,
		category: row.category,
		categorySource: row.categorySource,
		leftOutOfTotals: row.leftOutOfTotals,
		note: row.note,
		tags: row.tags ?? [],
	}));
}

const CATEGORY_LABELS = new Map<string, string>(
	BANK_TRANSACTION_CATEGORY_DEFINITIONS.map(({value, label}) => [value, label]),
);

/**
 * The transactions as Wisp's own CSV (`WISP_EXPORT_LAYOUT`), which imports into any account again. A booked row
 * without a booking date gives its day, so it still reads; a pending row is marked so the import skips it.
 */
export function toTransactionsCsv(transactions: readonly ExportedTransaction[]): string {
	const lines = transactions.map((transaction) =>
		[
			transaction.pending ? (transaction.bookingDate ?? '') : (transaction.bookingDate ?? transaction.date ?? ''),
			transaction.valueDate ?? '',
			transaction.transactionDate ?? '',
			text(transaction.account),
			transaction.accountIban ?? '',
			transaction.currency,
			transaction.amount,
			transaction.pending ? 'pending' : 'booked',
			text(transaction.counterpartyName),
			transaction.counterpartyIban ?? '',
			text(transaction.description),
			text(transaction.category ? (CATEGORY_LABELS.get(transaction.category) ?? transaction.category) : null),
			text(transaction.note),
			text(transaction.tags.join(';')),
		].join(','),
	);
	return [WISP_EXPORT_HEADER.join(','), ...lines].join('\r\n') + '\r\n';
}

/** `-24.95000000` as `-24.95`: at least two decimals, never trailing zeros beyond them. */
function plainAmount(amount: string): string {
	const [whole, fraction = ''] = amount.split('.');
	return `${whole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`;
}

/**
 * A quoted text cell, on one line. A spreadsheet runs a cell that starts with `=`, `+`, `-` or `@` as a formula, and
 * bank text comes from anyone who can send a payment, so such a cell starts with an apostrophe instead.
 */
function text(value: string | null): string {
	if (!value) return '';
	const oneLine = value.replace(/[\r\n]+/g, ' ');
	const safe = /^[=+\-@\t]/.test(oneLine) ? `'${oneLine}` : oneLine;
	return `"${safe.replace(/"/g, '""')}"`;
}
