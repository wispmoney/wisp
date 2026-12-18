import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {BANK_TRANSACTION_CATEGORIES, type BankTransactionCategory} from '@wisp/contracts';
import {EntityManager, Repository, SelectQueryBuilder} from 'typeorm';

import {CreditDebitIndicator, toBankTransactionDirection} from '../bank-transaction-direction';
import {BankTransaction} from '../bank-transaction.entity';
import {safeErrorName} from '../banking.utils';
import {toHistoryNote} from './bank-transaction-categorization-input';
import {
	COUNTERPARTY_HISTORY_MONTHS,
	MAX_COUNTERPARTY_HISTORY_OPPOSITE_DIRECTION,
	MAX_COUNTERPARTY_HISTORY_SAME_DIRECTION,
	MAX_MANUAL_CATEGORY_EXAMPLES,
	MAX_RELATED_MERCHANT_PAYMENT_GROUPS,
	MAX_SAME_AMOUNT_AI_PAYMENTS,
	MAX_SAME_AMOUNT_MANUAL_PAYMENTS,
	MIN_SAME_AMOUNT_PAYMENTS,
} from './bank-transaction-categorization-input.schema';
import {
	CounterpartyHistoryEntry,
	PreviousManualCategory,
	RelatedMerchant,
	SameAmountPayment,
} from './bank-transaction-categorization.types';
import {
	getLeadingMerchantKeys,
	getMerchantKeyName,
	getMerchantKeysForName,
	isTransferDescription,
} from './bank-transaction-merchant-key';
import type {ClaimedTransaction} from './categorization-row-store.service';
import {counterpartyPaymentSql} from './category-fields';
import {ManualCategoryCounts, REUSABLE_MANUAL_CATEGORIES} from './manual-category-follow-up';

type ManualCategoryExample = PreviousManualCategory['recentExamples'][number];

/** An IBAN the owner's rows show under this many merchant names is a payment processor's collection account. */
const MIN_COLLECTION_ACCOUNT_MERCHANTS = 2;

export type PaymentHistory = {
	sameAmountPayments?: SameAmountPayment[];
	counterpartyHistory?: CounterpartyHistoryEntry[];
};

type SameAmountRow = {
	id: string;
	category: BankTransactionCategory;
	source: 'MANUAL' | 'AI';
	description: string | null;
	remittanceInformation: string | null;
	date: string | null;
};

type CounterpartyRow = {
	id: string;
	merchantKey: string | null;
	counterpartyIban: string | null;
	amount: string;
	currency: string;
	creditDebitIndicator: CreditDebitIndicator;
	category: BankTransactionCategory;
	date: string;
};

type RelatedMerchantRow = {
	merchantKey: string;
	bankAccountId: string;
	category: BankTransactionCategory;
	source: 'MANUAL' | 'HISTORY' | 'AI';
	description: string | null;
	transactionStatus: string | null;
	date: string;
};

const MIN_AI_RELATED_PAYMENTS = 2;

function isRelatedEvidence({category, description, transactionStatus}: RelatedMerchantRow): boolean {
	// A transfer's payee is a person, and a person and a business can share the start of a name.
	if (category === 'TRANSFER_IN' || category === 'TRANSFER_OUT' || isTransferDescription(description)) return false;
	// A card hold can stay beside its booked payment, which would count one purchase twice.
	return transactionStatus?.trim().toUpperCase() !== 'PDNG';
}

export function transactionDateSql(alias = 'transaction'): string {
	return `COALESCE(${alias}."transactionDate", ${alias}."bookingDate", ${alias}."valueDate")`;
}

@Injectable()
export class CategorizationContextLoader {
	private readonly logger = new Logger(CategorizationContextLoader.name);

	constructor(
		@InjectRepository(BankTransaction)
		private readonly repository: Repository<BankTransaction>,
	) {}

	/** Batches built by reconciliation can contain several accounts, so history is loaded and matched per account. */
	async loadManualCategoryHistory(
		batch: readonly ClaimedTransaction[],
	): Promise<Map<string, PreviousManualCategory[]>> {
		const batchByAccount = new Map<string, {id: string; merchantKey: string}[]>();
		for (const {transaction} of batch) {
			const accountId = transaction.bankAccount?.bankConnection?.accountId;
			const {id, merchantKey} = transaction;
			if (!accountId || !merchantKey) continue;
			batchByAccount.set(accountId, [...(batchByAccount.get(accountId) ?? []), {id, merchantKey}]);
		}

		const hintsByTransaction = new Map<string, PreviousManualCategory[]>();
		try {
			await Promise.all(
				[...batchByAccount].map(async ([accountId, entries]) => {
					const merchantKeys = [...new Set(entries.map(({merchantKey}) => merchantKey))];
					const [history, examples] = await Promise.all([
						this.loadManualCategoryCounts(accountId, merchantKeys),
						this.loadManualCategoryExamples(accountId, merchantKeys),
					]);
					for (const {id, merchantKey} of entries) {
						const counts = history.get(merchantKey);
						if (counts?.size)
							hintsByTransaction.set(id, toPreviousManualCategories(counts, examples.get(merchantKey)));
					}
				}),
			);
		} catch (error) {
			this.logger.warn(`Manual category history lookup failed: ${safeErrorName(error)}`);
			return new Map();
		}
		return hintsByTransaction;
	}

	async loadPaymentHistory(batch: readonly ClaimedTransaction[]): Promise<Map<string, PaymentHistory>> {
		const batchByAccount = new Map<string, ClaimedTransaction[]>();
		for (const claimed of batch) {
			const accountId = claimed.transaction.bankAccount?.bankConnection?.accountId;
			if (!accountId) continue;
			batchByAccount.set(accountId, [...(batchByAccount.get(accountId) ?? []), claimed]);
		}

		const historyByTransaction = new Map<string, PaymentHistory>();
		try {
			await Promise.all(
				[...batchByAccount].map(async ([accountId, entries]) => {
					const [sameAmounts, counterparty] = await Promise.all([
						this.loadSameAmountPayments(accountId, entries),
						this.loadCounterpartyRows(accountId, entries),
					]);
					for (const claimed of entries) {
						const sameAmountRows = sameAmounts.get(claimed.transaction.id);
						const shown = new Set(sameAmountRows?.map(({id}) => id));
						const counterpartyHistory = toCounterpartyHistory(claimed, counterparty, shown);
						const history: PaymentHistory = {
							...(sameAmountRows && {
								sameAmountPayments: sameAmountRows.map((row) => ({
									date: row.date,
									category: row.category,
									source: row.source,
									text: toHistoryNote(row),
								})),
							}),
							...(counterpartyHistory.length > 0 && {counterpartyHistory}),
						};
						if (history.sameAmountPayments || history.counterpartyHistory)
							historyByTransaction.set(claimed.transaction.id, history);
					}
				}),
			);
		} catch (error) {
			this.logger.warn(`Payment history lookup failed: ${safeErrorName(error)}`);
			return new Map();
		}
		return historyByTransaction;
	}

	async loadRelatedMerchants(batch: readonly ClaimedTransaction[]): Promise<Map<string, RelatedMerchant>> {
		const batchByAccount = new Map<string, {transaction: BankTransaction; ownDate: string; keys: string[]}[]>();
		for (const {transaction} of batch) {
			const accountId = transaction.bankAccount?.bankConnection?.accountId;
			const ownDate = ownTransactionDate(transaction);
			if (!accountId || !ownDate || !transaction.merchantKey || isTransferDescription(transaction.description))
				continue;
			const keys = getLeadingMerchantKeys(transaction.merchantKey);
			if (keys.length === 0) continue;
			batchByAccount.set(accountId, [...(batchByAccount.get(accountId) ?? []), {transaction, ownDate, keys}]);
		}

		const relatedByTransaction = new Map<string, RelatedMerchant>();
		try {
			await Promise.all(
				[...batchByAccount].map(async ([accountId, entries]) => {
					const ownDates = entries.map(({ownDate}) => ownDate).sort();
					const rows = await this.loadRelatedMerchantRows(
						accountId,
						[
							...new Set(
								entries.flatMap(({transaction, keys}) => [
									...counterpartyMerchantKeys(transaction),
									...keys,
								]),
							),
						],
						{
							from: monthsBefore(ownDates[0], COUNTERPARTY_HISTORY_MONTHS),
							to: ownDates[ownDates.length - 1],
						},
					);
					for (const {transaction, ownDate, keys} of entries) {
						const from = monthsBefore(ownDate, COUNTERPARTY_HISTORY_MONTHS);
						const earlier = rows.filter(({date}) => date >= from && date <= ownDate);
						// `counterpartyHistory` is capped, so rows in review can crowd the merchant's own category out of it.
						const ownKeys = counterpartyMerchantKeys(transaction);
						if (earlier.some(({merchantKey}) => ownKeys.includes(merchantKey))) continue;
						for (const key of keys) {
							const payments = toRelatedPayments(
								earlier.filter((row) => row.merchantKey === key && isRelatedEvidence(row)),
								transaction.bankAccountId,
							);
							const name = toHistoryNote({
								description: getMerchantKeyName(key),
								remittanceInformation: null,
							});
							if (payments.length === 0 || !name) continue;
							relatedByTransaction.set(transaction.id, {name, payments});
							break;
						}
					}
				}),
			);
		} catch (error) {
			this.logger.warn(`Related merchant lookup failed: ${safeErrorName(error)}`);
			return new Map();
		}
		return relatedByTransaction;
	}

	private async loadRelatedMerchantRows(
		accountId: string,
		merchantKeys: readonly string[],
		{from, to}: {from: string; to: string},
	): Promise<RelatedMerchantRow[]> {
		const date = transactionDateSql();
		return this.ownerHistoryQuery(accountId)
			.select('transaction.merchantKey', 'merchantKey')
			.addSelect('transaction.bankAccountId', 'bankAccountId')
			.addSelect('transaction.category', 'category')
			.addSelect('transaction.categorySource', 'source')
			.addSelect('transaction.description', 'description')
			.addSelect('transaction.transactionStatus', 'transactionStatus')
			.addSelect(`${date}::text`, 'date')
			.andWhere('transaction."merchantKey" IN (:...relatedMerchantKeys)', {relatedMerchantKeys: merchantKeys})
			.andWhere('transaction."categoryStatus" = :completed', {completed: 'COMPLETED'})
			.andWhere('transaction."categorySource" IN (:...relatedSources)', {
				relatedSources: ['MANUAL', 'HISTORY', 'AI'],
			})
			.andWhere('transaction.category IN (:...relatedCategories)', {
				relatedCategories: REUSABLE_MANUAL_CATEGORIES,
			})
			.andWhere(`${date} BETWEEN :relatedFrom AND :relatedTo`, {relatedFrom: from, relatedTo: to})
			.getRawMany<RelatedMerchantRow>();
	}

	private async loadSameAmountPayments(
		accountId: string,
		batch: readonly ClaimedTransaction[],
	): Promise<Map<string, SameAmountRow[]>> {
		const entries = batch.filter(
			({transaction, input}) => transaction.merchantKey && input.direction === 'EXPENSE',
		);
		const paymentsByTransaction = new Map<string, SameAmountRow[]>();
		if (entries.length === 0) return paymentsByTransaction;
		const date = transactionDateSql();
		const merchantKeys = [...new Set(entries.map(({transaction}) => transaction.merchantKey!))];
		const amounts = [...new Set(entries.map(({transaction}) => transaction.amount))];
		const rows = await this.merchantHistoryQuery(accountId, merchantKeys)
			.select('transaction.id', 'id')
			.addSelect('transaction.merchantKey', 'merchantKey')
			.addSelect('transaction.amount', 'amount')
			.addSelect('transaction.currency', 'currency')
			.addSelect('transaction.category', 'category')
			.addSelect('transaction.categorySource', 'source')
			.addSelect('transaction.description', 'description')
			.addSelect('transaction.remittanceInformation', 'remittanceInformation')
			.addSelect(`${date}::text`, 'date')
			.andWhere('transaction."categoryStatus" = :completed', {completed: 'COMPLETED'})
			.andWhere('transaction."categorySource" IN (:...sources)', {sources: ['MANUAL', 'AI']})
			.andWhere('transaction.amount IN (:...amounts)', {amounts})
			.orderBy(date, 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.id', 'DESC')
			.getRawMany<SameAmountRow & {merchantKey: string; amount: string; currency: string}>();
		for (const {transaction} of entries) {
			const ownDate = ownTransactionDate(transaction);
			const earlier = rows.filter(
				(row) =>
					row.id !== transaction.id &&
					row.merchantKey === transaction.merchantKey &&
					row.amount === transaction.amount &&
					row.currency === transaction.currency &&
					(!ownDate || !row.date || row.date <= ownDate),
			);
			// The owner's picks newest first. From AI rows, the two oldest per category: the payments that first
			// stated a purpose stay in view when later rows carry the category without one.
			const aiPerCategory = new Map<BankTransactionCategory, number>();
			const payments = [
				...earlier.filter(({source}) => source === 'MANUAL').slice(0, MAX_SAME_AMOUNT_MANUAL_PAYMENTS),
				...earlier
					.filter(({source}) => source === 'AI')
					.reverse()
					.filter(({category}) => {
						const count = aiPerCategory.get(category) ?? 0;
						aiPerCategory.set(category, count + 1);
						return count < 2;
					})
					.slice(0, MAX_SAME_AMOUNT_AI_PAYMENTS),
			];
			if (payments.length >= MIN_SAME_AMOUNT_PAYMENTS) paymentsByTransaction.set(transaction.id, payments);
		}
		return paymentsByTransaction;
	}

	/**
	 * A row whose stored category is no longer in the category list is left out. A payment processor's collection
	 * account names no counterparty, so rows on one match by merchant name only.
	 */
	private async loadCounterpartyRows(
		accountId: string,
		batch: readonly ClaimedTransaction[],
	): Promise<{rows: CounterpartyRow[]; collectionIbans: ReadonlySet<string>}> {
		const entries = batch.flatMap(({transaction}) => {
			const ownDate = ownTransactionDate(transaction);
			return ownDate && (transaction.merchantKey || transaction.counterpartyIban) ? [{transaction, ownDate}] : [];
		});
		if (entries.length === 0) return {rows: [], collectionIbans: new Set()};
		const merchantKeys = [...new Set(entries.flatMap(({transaction}) => counterpartyMerchantKeys(transaction)))];
		const batchIbans = [
			...new Set(
				entries.flatMap(({transaction}) =>
					transaction.counterpartyIban ? [transaction.counterpartyIban] : [],
				),
			),
		];
		const collectionIbans =
			batchIbans.length > 0 ? await this.loadCollectionAccountIbans(accountId, batchIbans) : new Set<string>();
		const ibans = batchIbans.filter((iban) => !collectionIbans.has(iban));
		const matches = [
			...(merchantKeys.length > 0 ? ['transaction."merchantKey" IN (:...historyMerchantKeys)'] : []),
			...(ibans.length > 0 ? ['transaction."counterpartyIban" IN (:...historyIbans)'] : []),
		];
		if (matches.length === 0) return {rows: [], collectionIbans};
		const ownDates = entries.map(({ownDate}) => ownDate).sort();
		const date = transactionDateSql();
		const rows = await this.ownerHistoryQuery(accountId)
			.select('transaction.id', 'id')
			.addSelect('transaction.merchantKey', 'merchantKey')
			.addSelect('transaction.counterpartyIban', 'counterpartyIban')
			.addSelect('transaction.amount', 'amount')
			.addSelect('transaction.currency', 'currency')
			.addSelect('transaction.creditDebitIndicator', 'creditDebitIndicator')
			.addSelect('transaction.category', 'category')
			.addSelect(`${date}::text`, 'date')
			.andWhere('transaction."categoryStatus" = :completed', {completed: 'COMPLETED'})
			.andWhere('transaction.category IN (:...historyCategories)', {
				historyCategories: BANK_TRANSACTION_CATEGORIES,
			})
			.andWhere(`${date} BETWEEN :historyFrom AND :historyTo`, {
				historyFrom: monthsBefore(ownDates[0], COUNTERPARTY_HISTORY_MONTHS),
				historyTo: ownDates[ownDates.length - 1],
			})
			.andWhere(`(${matches.join(' OR ')})`, {historyMerchantKeys: merchantKeys, historyIbans: ibans})
			.orderBy(date, 'DESC')
			.addOrderBy('transaction.id', 'DESC')
			.getRawMany<CounterpartyRow>();
		return {rows, collectionIbans};
	}

	async loadManualCategoryCounts(
		accountId: string,
		merchantKeys: readonly string[],
		{
			correction,
			manager,
		}: {
			correction?: {transactionIds: readonly string[]; category: BankTransactionCategory};
			manager?: EntityManager;
		} = {},
	): Promise<Map<string, ManualCategoryCounts>> {
		const category = correction
			? 'CASE WHEN transaction.id = ANY(:correctedIds) THEN :correctedCategory ELSE transaction.category END'
			: 'transaction.category';
		const isManual = correction
			? '(transaction."categorySource" = :manualSource OR transaction.id = ANY(:correctedIds))'
			: 'transaction."categorySource" = :manualSource';
		const rows = await this.merchantHistoryQuery(accountId, merchantKeys, {category, manager})
			.select('transaction.merchantKey', 'merchantKey')
			.addSelect(category, 'category')
			.addSelect('COUNT(*)::int', 'count')
			.andWhere(isManual, {
				manualSource: 'MANUAL',
				...(correction && {correctedIds: correction.transactionIds, correctedCategory: correction.category}),
			})
			.groupBy('transaction."merchantKey"')
			.addGroupBy(category)
			.getRawMany<{merchantKey: string; category: BankTransactionCategory; count: number}>();

		const history = new Map<string, ManualCategoryCounts>();
		for (const row of rows) {
			const counts = history.get(row.merchantKey) ?? new Map<BankTransactionCategory, number>();
			counts.set(row.category, Number(row.count));
			history.set(row.merchantKey, counts);
		}
		return history;
	}

	/** `category` lets a correction preview count one row under its new category. */
	private merchantHistoryQuery(
		accountId: string,
		merchantKeys: readonly string[],
		{category = 'transaction.category', manager}: {category?: string; manager?: EntityManager} = {},
	): SelectQueryBuilder<BankTransaction> {
		return this.ownerHistoryQuery(accountId, manager)
			.andWhere(`${category} IN (:...reusableCategories)`, {reusableCategories: REUSABLE_MANUAL_CATEGORIES})
			.andWhere('transaction."merchantKey" IN (:...merchantKeys)', {merchantKeys});
	}

	private ownerHistoryQuery(accountId: string, manager?: EntityManager): SelectQueryBuilder<BankTransaction> {
		return (manager?.getRepository(BankTransaction) ?? this.repository)
			.createQueryBuilder('transaction')
			.innerJoin('transaction.bankAccount', 'bankAccount')
			.innerJoin('bankAccount.bankConnection', 'connection')
			.where('connection."accountId" = :accountId', {accountId})
			.andWhere(counterpartyPaymentSql('transaction'));
	}

	private async loadCollectionAccountIbans(accountId: string, ibans: readonly string[]): Promise<Set<string>> {
		const merchantName = `SUBSTRING(transaction."merchantKey" FROM STRPOS(transaction."merchantKey", ':') + 1)`;
		const rows = await this.ownerHistoryQuery(accountId)
			.select('transaction.counterpartyIban', 'iban')
			.addSelect(`COUNT(DISTINCT ${merchantName})::int`, 'merchants')
			.andWhere('transaction."counterpartyIban" IN (:...ibans)', {ibans})
			.andWhere('transaction."merchantKey" IS NOT NULL')
			.groupBy('transaction."counterpartyIban"')
			.getRawMany<{iban: string; merchants: number}>();
		return new Set(
			rows.filter(({merchants}) => Number(merchants) >= MIN_COLLECTION_ACCOUNT_MERCHANTS).map(({iban}) => iban),
		);
	}

	/** Lets the model tell apart different kinds of payments to the same payee. */
	private async loadManualCategoryExamples(
		accountId: string,
		merchantKeys: readonly string[],
	): Promise<Map<string, Map<BankTransactionCategory, ManualCategoryExample[]>>> {
		const date = transactionDateSql();
		const rows = await this.merchantHistoryQuery(accountId, merchantKeys)
			.select('transaction.merchantKey', 'merchantKey')
			.addSelect('transaction.category', 'category')
			.addSelect('transaction.amount', 'amount')
			.addSelect('transaction.currency', 'currency')
			.addSelect(`${date}::text`, 'date')
			.addSelect('transaction.description', 'description')
			.addSelect('transaction.remittanceInformation', 'remittanceInformation')
			.andWhere('transaction."categorySource" = :manualSource', {manualSource: 'MANUAL'})
			.orderBy(date, 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.id', 'DESC')
			.getRawMany<{
				merchantKey: string;
				category: BankTransactionCategory;
				amount: string;
				currency: string;
				date: string | null;
				description: string | null;
				remittanceInformation: string | null;
			}>();

		const examples = new Map<string, Map<BankTransactionCategory, ManualCategoryExample[]>>();
		for (const row of rows) {
			const {merchantKey, category} = row;
			const byCategory = examples.get(merchantKey) ?? new Map<BankTransactionCategory, ManualCategoryExample[]>();
			const list = byCategory.get(category) ?? [];
			if (list.length < MAX_MANUAL_CATEGORY_EXAMPLES)
				list.push({
					amount: normalizeAmount(row.amount),
					currency: row.currency,
					date: row.date,
					text: toHistoryNote(row),
				});
			byCategory.set(category, list);
			examples.set(merchantKey, byCategory);
		}
		return examples;
	}
}

/** Rows in `shown` are already in the transaction's `sameAmountPayments`. */
function toCounterpartyHistory(
	{transaction, input}: ClaimedTransaction,
	{rows, collectionIbans}: {rows: readonly CounterpartyRow[]; collectionIbans: ReadonlySet<string>},
	shown: ReadonlySet<string>,
): CounterpartyHistoryEntry[] {
	const ownDate = ownTransactionDate(transaction);
	const iban =
		transaction.counterpartyIban && !collectionIbans.has(transaction.counterpartyIban)
			? transaction.counterpartyIban
			: null;
	if (!ownDate) return [];
	const from = monthsBefore(ownDate, COUNTERPARTY_HISTORY_MONTHS);
	const merchantKeys = new Set(counterpartyMerchantKeys(transaction));
	const remaining = {
		same: MAX_COUNTERPARTY_HISTORY_SAME_DIRECTION,
		opposite: MAX_COUNTERPARTY_HISTORY_OPPOSITE_DIRECTION,
	};
	const history: CounterpartyHistoryEntry[] = [];
	for (const row of rows) {
		const sameCounterparty =
			(!!iban && row.counterpartyIban === iban) || (!!row.merchantKey && merchantKeys.has(row.merchantKey));
		if (!sameCounterparty || row.id === transaction.id || shown.has(row.id)) continue;
		if (row.date > ownDate || row.date < from) continue;
		const direction = toBankTransactionDirection(row.creditDebitIndicator);
		const side = direction === input.direction ? 'same' : 'opposite';
		if (remaining[side] === 0) continue;
		remaining[side] -= 1;
		history.push({
			date: row.date,
			amount: normalizeAmount(row.amount),
			currency: row.currency,
			direction,
			category: row.category,
		});
	}
	return history;
}

/**
 * Payments on the transaction's own bank account first, then the most frequent. A category counts when the owner chose
 * it or the model chose it for several payments: one wrong answer would otherwise spread to every branch of a chain.
 */
function toRelatedPayments(rows: readonly RelatedMerchantRow[], bankAccountId: string): RelatedMerchant['payments'] {
	const groups = new Map<string, RelatedMerchant['payments'][number]>();
	for (const row of rows) {
		const sameAccount = row.bankAccountId === bankAccountId;
		// HISTORY is a choice the owner applied from another of the merchant's payments.
		const source = row.source === 'AI' ? 'AI' : 'MANUAL';
		const key = JSON.stringify([sameAccount, row.category, source]);
		const group = groups.get(key) ?? {category: row.category, source, sameAccount, count: 0};
		group.count += 1;
		groups.set(key, group);
	}
	const usable = ({category}: RelatedMerchant['payments'][number]) => {
		const sameCategory = rows.filter((row) => row.category === category);
		return sameCategory.length >= MIN_AI_RELATED_PAYMENTS || sameCategory.some(({source}) => source !== 'AI');
	};
	return [...groups.values()]
		.filter(usable)
		.sort(
			(left, right) =>
				Number(right.sameAccount) - Number(left.sameAccount) ||
				right.count - left.count ||
				left.category.localeCompare(right.category) ||
				left.source.localeCompare(right.source),
		)
		.slice(0, MAX_RELATED_MERCHANT_PAYMENT_GROUPS);
}

/** The transaction's merchant key in both directions, so payments to and from the counterparty both match. */
function counterpartyMerchantKeys(transaction: BankTransaction): string[] {
	const name = getMerchantKeyName(transaction.merchantKey);
	return name ? getMerchantKeysForName(name) : [];
}

function ownTransactionDate(transaction: BankTransaction): string | null {
	return transaction.transactionDate ?? transaction.bookingDate ?? transaction.valueDate;
}

/** The `YYYY-MM-DD` date `months` calendar months earlier, on the month's last day when it is shorter, as SQL does. */
function monthsBefore(date: string, months: number): string {
	const [year, month, day] = date.split('-').map(Number);
	const target = new Date(Date.UTC(year, month - 1 - months, 1));
	const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
	target.setUTCDate(Math.min(day, lastDay));
	return target.toISOString().slice(0, 10);
}

function toPreviousManualCategories(
	counts: ManualCategoryCounts,
	examples: Map<BankTransactionCategory, ManualCategoryExample[]> | undefined,
): PreviousManualCategory[] {
	return [...counts]
		.sort(
			([leftCategory, left], [rightCategory, right]) => right - left || leftCategory.localeCompare(rightCategory),
		)
		.map(([category, count]) => ({category, count, recentExamples: examples?.get(category) ?? []}));
}

/** "-12.30000000" -> "-12.30": numeric columns come back with the full scale. */
function normalizeAmount(amount: string): string {
	return amount.replace(/(\.\d{2}\d*?)0+$/, '$1');
}
