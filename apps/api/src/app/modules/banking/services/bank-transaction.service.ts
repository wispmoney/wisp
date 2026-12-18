import {Injectable, NotFoundException} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {
	BankConnectionTransactionsResponse,
	BankTransactionBulkLeftOutOfTotalsResult,
	BankTransactionBulkTagResult,
	BankTransactionCategorizationSource,
	BankTransactionCategorizationStatus,
	BankTransactionCategory,
	BankTransactionCategoryImpact,
	BankTransactionCategoryImpactTransaction,
	BankTransactionCategoryUpdateResult,
	BankTransactionCounterpart,
	BankTransactionOwnTransfer,
	BankTransactionRecurring,
	BankTransaction as BankTransactionResponse,
	BankTransactionSortField,
	BankTransactionsResponse,
	ReportScopeQuery,
	ScopedBankTransactionsResponse,
} from '@wisp/contracts';
import {EntityManager, Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BANKING_TRANSACTION_NOT_FOUND} from '../api/constants/banking-messages.constants';
import type {BulkSelection} from '../api/dtos/bank-transaction-bulk-selection.dto';
import {
	BankTransactionQueryDto,
	DEFAULT_BANK_TRANSACTION_PAGE_INDEX,
	DEFAULT_BANK_TRANSACTION_PAGE_SIZE,
} from '../api/dtos/bank-transaction-query.dto';
import {BankConnection} from '../bank-connection.entity';
import {toBankTransactionDirection} from '../bank-transaction-direction';
import {getBankTransactionCashFlowTreatment} from '../bank-transaction-financial-event';
import {BANK_TRANSACTION_TYPES} from '../bank-transaction-type';
import {BankTransaction} from '../bank-transaction.entity';
import {ManualCategoryService} from '../categorization/manual-category.service';
import {
	type Correction,
	leaveEditedRowsOutOfUndo,
	lockOwnerCorrections,
	recordCorrection,
} from '../corrections/correction-records';
import {findExportedTransactions, toTransactionsCsv} from '../export/transactions-csv';
import {MerchantLogoService} from '../merchant-logos/merchant-logo.service';
import type {OwnTransferOverride} from '../own-transfer/own-transfer-detection';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
import type {Report} from '../summary/report-scope';
import {TagService} from '../tags/tag.service';
import {AccountHistoryWriterService} from './account-history-writer.service';
import {
	SQL_MERCHANT_GROUP,
	applyBankTransactionFilters,
	createOwnerScopedQuery as createLedgerQuery,
	filterDates,
	limitToReportAccounts,
} from './bank-transaction-filters';
import {findSelectedTransactions, resolveBulkSelection} from './bulk-selection';
import {findOwnedConnection} from './find-owned-connection';
import {OwnTransferService} from './own-transfer.service';
import {type ReportOwner, ReportScopeService, reportPeriod, scopePeriod} from './report-scope.service';

const SORT_COLUMNS: Record<BankTransactionSortField, string> = {
	date: 'transaction.date',
	amount: 'transaction.amountInBaseCurrency',
	category: 'transaction.category',
	source: 'connection.aspspName',
};

@Injectable()
export class BankTransactionService {
	constructor(
		@InjectRepository(BankConnection)
		private readonly bankConnectionRepository: Repository<BankConnection>,
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly ownTransferService: OwnTransferService,
		private readonly manualCategoryService: ManualCategoryService,
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly merchantLogoService: MerchantLogoService,
		private readonly tagService: TagService,
		private readonly accountHistoryWriter: AccountHistoryWriterService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async findScoped(
		owner: ReportOwner,
		{filter, ...query}: BankTransactionQueryDto,
		scope: ReportScopeQuery,
		asOf: string,
	): Promise<ScopedBankTransactionsResponse> {
		const {id: accountId} = owner;
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const date = filterDates(filter);
		const period = scopePeriod(scope)
			? reportPeriod(scope, report.calendar, asOf, asOf)
			: {start: date?.from ?? null, end: date?.to ?? asOf};
		const listed = {start: later(date?.from, period.start), end: earlier(date?.to, period.end)};
		const {through} = report.count(listed);
		return {
			...(through
				? await this.findAll(
						accountId,
						{...query, filter: {...filter, date: {from: listed.start ?? undefined, to: through}}},
						report.bankAccountIds,
					)
				: {transactions: [], total: 0}),
			scope: report.describe(listed),
		};
	}

	async findAll(
		accountId: Account['id'],
		queryParams: BankTransactionQueryDto,
		bankAccountIds?: Report['bankAccountIds'],
	): Promise<BankTransactionsResponse> {
		const pageIndex = queryParams.pagination?.pageIndex ?? DEFAULT_BANK_TRANSACTION_PAGE_INDEX;
		const pageSize = queryParams.pagination?.pageSize ?? DEFAULT_BANK_TRANSACTION_PAGE_SIZE;
		const query = this.createOwnerScopedQuery(accountId);

		const seriesKey = queryParams.filter?.recurringSeriesKey;
		const recurringIds = seriesKey
			? await this.recurringSeriesService.findTransactionIds(accountId, seriesKey)
			: undefined;
		applyBankTransactionFilters(query, queryParams.filter, recurringIds);
		limitToReportAccounts(query, bankAccountIds);

		const sortField = queryParams.sort?.by ?? 'date';
		const sortOrder = queryParams.sort?.order ?? 'DESC';
		query.orderBy(SORT_COLUMNS[sortField], sortOrder, 'NULLS LAST');
		if (sortField !== 'date') {
			query.addOrderBy('transaction.date', 'DESC', 'NULLS LAST');
		}
		query
			.addOrderBy('transaction.bookingDate', 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.valueDate', 'DESC', 'NULLS LAST')
			// Providers send dates without a time, so the order sync first saw rows in breaks same-day ties.
			.addOrderBy('transaction.createdAt', 'DESC')
			.addOrderBy('transaction.id', 'DESC')
			// Every join is many-to-one, so a plain LIMIT pages rows without TypeORM's extra distinct-id query.
			.offset(pageIndex * pageSize)
			.limit(pageSize);

		const [transactions, total] = await query.getManyAndCount();
		return {transactions: await this.toResponses(accountId, transactions), total};
	}

	/** The Transactions list's filter as Wisp's own CSV, every matching row. */
	async exportCsv(accountId: Account['id'], filter: BankTransactionQueryDto['filter']): Promise<string> {
		const seriesKey = filter?.recurringSeriesKey;
		const recurringIds = seriesKey
			? await this.recurringSeriesService.findTransactionIds(accountId, seriesKey)
			: undefined;
		return toTransactionsCsv(
			await findExportedTransactions(this.bankTransactionRepository, accountId, filter, recurringIds),
		);
	}

	async findAllByConnectionId(
		accountId: Account['id'],
		connectionId: BankConnection['id'],
		limit: number,
	): Promise<BankConnectionTransactionsResponse> {
		await findOwnedConnection(this.bankConnectionRepository, accountId, connectionId);

		const query = createLedgerQuery(this.bankTransactionRepository, accountId)
			.andWhere('connection.id = :connectionId', {connectionId})
			.orderBy('transaction.date', 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.bookingDate', 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.valueDate', 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.createdAt', 'DESC')
			.addOrderBy('transaction.id', 'DESC')
			.limit(limit);

		const [transactions, total] = await query.getManyAndCount();
		const logos = await this.merchantLogoService.getLogoUrls(accountId, transactions);
		return {
			transactions: transactions.map((transaction) =>
				this.toSharedResponseFields(transaction, logos.get(transaction.id) ?? null),
			),
			total,
		};
	}

	async findById(accountId: Account['id'], id: BankTransaction['id']): Promise<BankTransactionResponse> {
		const transaction = await this.findOwnedTransaction(accountId, id);
		const [response] = await this.toResponses(accountId, [transaction]);
		return response;
	}

	/** The owner's transactions with these ids, in the ids' order; an id that is not theirs is left out. */
	async findByIds(accountId: Account['id'], ids: readonly string[]): Promise<BankTransactionResponse[]> {
		if (ids.length === 0) return [];
		const transactions = await this.createOwnerScopedQuery(accountId)
			.andWhere('transaction.id IN (:...ids)', {ids})
			.getMany();
		const order = new Map(ids.map((id, index) => [id, index]));
		transactions.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
		return this.toResponses(accountId, transactions);
	}

	async getRecurring(
		accountId: Account['id'],
		id: BankTransaction['id'],
		asOf: string,
	): Promise<BankTransactionRecurring | null> {
		await this.findOwnedTransaction(accountId, id);
		return this.recurringSeriesService.findByTransactionId(accountId, id, asOf);
	}

	async getCategoryImpact(
		accountId: Account['id'],
		id: BankTransaction['id'],
		category: BankTransactionCategory,
	): Promise<BankTransactionCategoryImpact> {
		const transaction = await this.findOwnedTransaction(accountId, id);
		const {followUp, transactions, total} = await this.manualCategoryService.previewManualCategory(
			accountId,
			transaction,
			category,
		);
		return {
			action: followUp?.action ?? null,
			category: followUp?.action === 'APPLY' ? followUp.category : null,
			transactions: transactions.map(toCategoryImpactTransaction),
			total,
		};
	}

	async updateCategory(
		accountId: Account['id'],
		id: BankTransaction['id'],
		category: BankTransactionCategory,
		applyToTransactionIds: readonly string[] = [],
	): Promise<BankTransactionCategoryUpdateResult> {
		const transaction = await this.findOwnedTransaction(accountId, id);
		const saved = await this.manualCategoryService.setManualCategory(
			accountId,
			transaction,
			category,
			applyToTransactionIds,
		);
		if (!saved) throw new NotFoundException(BANKING_TRANSACTION_NOT_FOUND);
		const [response] = await this.toResponses(accountId, [transaction]);
		return {...response, undoId: saved.undoId};
	}

	async updateOwnTransferOverride(
		accountId: Account['id'],
		id: BankTransaction['id'],
		override: OwnTransferOverride | null,
	): Promise<BankTransactionResponse> {
		const updated = await this.ownTransferService.updateOverride(accountId, id, override);
		if (!updated) throw new NotFoundException(BANKING_TRANSACTION_NOT_FOUND);
		return this.findById(accountId, id);
	}

	/**
	 * Recurring detection, the one stored value that reads the flag, detects again on its next read: the flag is part of
	 * the owner's history version.
	 */
	async updateLeftOutOfTotals(
		accountId: Account['id'],
		id: BankTransaction['id'],
		leftOutOfTotals: boolean,
	): Promise<BankTransactionResponse> {
		await this.findOwnedTransaction(accountId, id);
		await this.bankTransactionRepository.manager.transaction(async (manager) => {
			await lockOwnerCorrections(manager, accountId);
			const changedIds = await writeLeftOutOfTotals(manager, accountId, [id], leftOutOfTotals);
			await leaveEditedRowsOutOfUndo(manager, accountId, changedIds);
		});
		return this.findById(accountId, id);
	}

	/**
	 * A selection holding a row that is not the owner's, or a filter matching none, is refused (404) and nothing is
	 * written. A filter is matched again inside the write.
	 */
	async updateBulkLeftOutOfTotals(
		accountId: Account['id'],
		selection: BulkSelection,
		leftOutOfTotals: boolean,
	): Promise<BankTransactionBulkLeftOutOfTotalsResult> {
		return this.correctSelection(
			accountId,
			selection,
			{kind: 'LEFT_OUT_OF_TOTALS', leftOutOfTotals},
			(manager, ids) => writeLeftOutOfTotals(manager, accountId, ids, leftOutOfTotals),
		);
	}

	async updateNote(
		accountId: Account['id'],
		id: BankTransaction['id'],
		note: string | null,
	): Promise<BankTransactionResponse> {
		await this.findOwnedTransaction(accountId, id);
		await this.bankTransactionRepository.manager.transaction(async (manager) => {
			await lockOwnerCorrections(manager, accountId);
			const [changed] = await manager.query<[Array<{id: string}>, number]>(
				`UPDATE "bank_transactions" transaction SET "note" = $1
				FROM "bank_accounts" account, "bank_connections" connection
				WHERE transaction."id" = $2 AND account."id" = transaction."bankAccountId"
					AND connection."id" = account."bankConnectionId" AND connection."accountId" = $3
					AND transaction."note" IS DISTINCT FROM $1
				RETURNING transaction."id"`,
				[note, id, accountId],
			);
			await leaveEditedRowsOutOfUndo(
				manager,
				accountId,
				changed.map((row) => row.id),
			);
		});
		return this.findById(accountId, id);
	}

	async updateTags(
		accountId: Account['id'],
		id: BankTransaction['id'],
		tagIds: readonly string[],
	): Promise<BankTransactionResponse> {
		await this.findOwnedTransaction(accountId, id);
		await this.tagService.assertOwned(accountId, tagIds);
		await this.bankTransactionRepository.manager.transaction((manager) =>
			this.tagService.setTransactionTags(manager, accountId, id, tagIds),
		);
		return this.findById(accountId, id);
	}

	/**
	 * A selection holding a row that is not the owner's, a filter matching none, or a tag that is not the owner's is
	 * refused (404) and nothing is written. A filter is matched again inside the write.
	 */
	async tagBulk(
		accountId: Account['id'],
		selection: BulkSelection,
		tagId: string,
	): Promise<BankTransactionBulkTagResult> {
		await this.tagService.assertOwned(accountId, [tagId]);
		return this.correctSelection(accountId, selection, {kind: 'TAG', tagId}, (manager, ids) =>
			this.tagService.tagTransactions(manager, accountId, ids, tagId),
		);
	}

	/**
	 * `write` returns the ids it changed. Takes no sync lease: it writes only columns sync leaves alone, so it never
	 * waits for a running sync.
	 */
	private async correctSelection(
		accountId: Account['id'],
		selection: BulkSelection,
		correction: Correction,
		write: (manager: EntityManager, transactionIds: readonly string[]) => Promise<string[]>,
	): Promise<{updated: number; undoId?: string}> {
		const resolved = await resolveBulkSelection(this.recurringSeriesService, accountId, selection);
		// Before any shared lock, so a row that is not the owner's is answered 404 at once.
		await findSelectedTransactions(this.bankTransactionRepository.manager, accountId, resolved);
		return this.accountHistoryWriter.write(accountId, {}, async ({manager}) => {
			await lockOwnerCorrections(manager, accountId);
			const selected = await findSelectedTransactions(manager, accountId, resolved);
			const changedIds = await write(
				manager,
				selected.map(({id}) => id),
			);
			return {
				updated: changedIds.length,
				undoId: await recordCorrection(
					manager,
					accountId,
					correction,
					changedIds.map((transactionId) => ({transactionId})),
				),
			};
		});
	}

	private async findOwnedTransaction(accountId: Account['id'], id: BankTransaction['id']) {
		const transaction = await this.createOwnerScopedQuery(accountId)
			.andWhere('transaction.id = :transactionId', {transactionId: id})
			.getOne();
		if (!transaction) throw new NotFoundException(BANKING_TRANSACTION_NOT_FOUND);
		return transaction;
	}

	private createOwnerScopedQuery(accountId: Account['id']) {
		return (
			this.bankTransactionRepository
				.createQueryBuilder('transaction')
				.innerJoinAndSelect('transaction.bankAccount', 'bankAccount')
				.innerJoinAndSelect('bankAccount.bankConnection', 'connection')
				.innerJoin('connection.account', 'account')
				// Recognition only links legs of the same owner.
				.leftJoinAndSelect('transaction.ownTransferCounterpart', 'counterpart')
				.leftJoinAndSelect('counterpart.bankAccount', 'counterpartBankAccount')
				.leftJoinAndSelect('counterpartBankAccount.bankConnection', 'counterpartConnection')
				.leftJoinAndSelect('transaction.currencyExchangeCounterpart', 'exchangeCounterpart')
				.leftJoinAndSelect('exchangeCounterpart.bankAccount', 'exchangeCounterpartBankAccount')
				.leftJoinAndSelect('exchangeCounterpartBankAccount.bankConnection', 'exchangeCounterpartConnection')
				.where('account.id = :accountId', {accountId})
		);
	}

	/** Responses with each transaction's merchant logo and group, looked up once for the whole list. */
	private async toResponses(
		accountId: Account['id'],
		transactions: BankTransaction[],
	): Promise<BankTransactionResponse[]> {
		const [logos, groups, tags] = await Promise.all([
			this.merchantLogoService.getLogoUrls(accountId, transactions),
			this.findMerchantGroupIds(accountId, transactions),
			this.tagService.findForTransactions(
				accountId,
				transactions.map(({id}) => id),
			),
		]);
		return transactions.map((transaction) => ({
			...this.toResponse(transaction, logos.get(transaction.id) ?? null, groups.get(transaction.id) ?? null),
			tags: tags.get(transaction.id) ?? [],
		}));
	}

	private async findMerchantGroupIds(
		accountId: Account['id'],
		transactions: readonly BankTransaction[],
	): Promise<Map<string, string>> {
		const ids = transactions.filter((transaction) => transaction.merchantKey).map(({id}) => id);
		if (ids.length === 0) return new Map();
		const rows = await createLedgerQuery(this.bankTransactionRepository, accountId)
			.select('"transaction"."id"', 'id')
			.addSelect(SQL_MERCHANT_GROUP, 'groupId')
			.andWhere('"transaction"."id" IN (:...ids)', {ids})
			.getRawMany<{id: string; groupId: string | null}>();
		return new Map(rows.flatMap(({id, groupId}) => (groupId ? [[id, groupId] as const] : [])));
	}

	private toResponse(
		transaction: BankTransaction,
		merchantLogoUrl: string | null,
		merchantGroupId: string | null,
	): Omit<BankTransactionResponse, 'tags'> {
		return {
			...this.toSharedResponseFields(transaction, merchantLogoUrl),
			categoryWaitingUntil: transaction.category === null ? transaction.categoryWaitingUntil : null,
			merchantGroupId,
			date: transaction.date,
			transactionDate: transaction.transactionDate,
			direction: toBankTransactionDirection(transaction.creditDebitIndicator),
			transactionType: transaction.transactionType ?? BANK_TRANSACTION_TYPES.OTHER,
			providerTransactionDescription: transaction.bankTransactionDescription,
			balanceAfterAmount: transaction.balanceAfterAmount,
			balanceAfterCurrency: transaction.balanceAfterCurrency,
			instructedAmount: transaction.instructedAmount,
			instructedCurrency: transaction.instructedCurrency,
			exchangeRate: transaction.exchangeRate,
			exchangeRateUnitCurrency: transaction.exchangeRateUnitCurrency,
			exchangeRateType: transaction.exchangeRateType,
			amountInBaseCurrency: transaction.amountInBaseCurrency,
			baseAmountMethod: transaction.baseAmountMethod,
			baseAmountRateDate: transaction.baseAmountRateDate,
			referenceNumber: transaction.referenceNumber,
			referenceNumberScheme: transaction.referenceNumberScheme,
			bankAccountId: transaction.bankAccount.id,
			bankName: transaction.bankAccount.bankConnection.aspspName,
			bankCountry: transaction.bankAccount.bankConnection.aspspCountry,
			bankAccountName: transaction.bankAccount.name,
			bankAccountAlias: transaction.bankAccount.alias,
			bankAccountHidden: transaction.bankAccount.isHidden,
			ownTransfer: this.toOwnTransferResponse(transaction),
			ownTransferOverride: transaction.ownTransferOverride ?? null,
			currencyExchangeCounterpart: this.toCounterpartResponse(transaction.currencyExchangeCounterpart),
			leftOutOfTotals: transaction.leftOutOfTotals,
			note: transaction.note,
		};
	}

	private toOwnTransferResponse(transaction: BankTransaction): BankTransactionOwnTransfer | null {
		if (!transaction.ownTransferEvidence) return null;
		return {
			evidence: transaction.ownTransferEvidence,
			counterpart: this.toCounterpartResponse(transaction.ownTransferCounterpart),
		};
	}

	private toCounterpartResponse(counterpart: BankTransaction | null | undefined): BankTransactionCounterpart | null {
		if (!counterpart) return null;
		return {
			id: counterpart.id,
			bankName: counterpart.bankAccount.bankConnection.aspspName,
			bankAccountName: counterpart.bankAccount.name,
			bankAccountAlias: counterpart.bankAccount.alias,
			amount: counterpart.amount,
			currency: counterpart.currency,
			bookingDate: counterpart.bookingDate,
		};
	}

	private toSharedResponseFields(transaction: BankTransaction, merchantLogoUrl: string | null) {
		const direction = toBankTransactionDirection(transaction.creditDebitIndicator);
		return {
			id: transaction.id,
			bookingDate: transaction.bookingDate,
			valueDate: transaction.valueDate,
			amount: transaction.amount,
			currency: transaction.currency,
			creditDebitIndicator: transaction.creditDebitIndicator,
			transactionStatus: transaction.transactionStatus,
			description: transaction.description,
			displayDescription: transaction.displayDescription,
			merchantLogoUrl,
			counterpartyName: transaction.counterpartyName,
			...toCategorizationFields(transaction),
			financialEventType: transaction.financialEventType,
			financialEventSource: transaction.financialEventSource,
			financialEventRuleVersion: transaction.financialEventRuleVersion,
			cashFlowTreatment: getBankTransactionCashFlowTreatment(
				transaction.financialEventType,
				direction,
				transaction.ownTransferEvidence,
			),
			categoryConfidence: transaction.categoryConfidence,
			categorySuggestions: transaction.categorySuggestions ?? [],
			merchantCategoryCode: transaction.merchantCategoryCode,
			remittanceInformation: transaction.remittanceInformation,
		};
	}
}

/** Sets the flag on the owner's rows with these ids; returns the ids it changed, so a rerun writes none. */
async function writeLeftOutOfTotals(
	manager: EntityManager,
	accountId: Account['id'],
	ids: readonly string[],
	leftOutOfTotals: boolean,
): Promise<string[]> {
	const [rows] = await manager.query<[Array<{id: string}>, number]>(
		`UPDATE "bank_transactions" transaction SET "leftOutOfTotals" = $1
		FROM "bank_accounts" account, "bank_connections" connection
		WHERE transaction."id" = ANY($2::uuid[]) AND account."id" = transaction."bankAccountId"
			AND connection."id" = account."bankConnectionId" AND connection."accountId" = $3
			AND transaction."leftOutOfTotals" IS DISTINCT FROM $1
		RETURNING transaction."id"`,
		[leftOutOfTotals, ids, accountId],
	);
	return rows.map(({id}) => id);
}

export function toCategoryImpactTransaction(row: BankTransaction): BankTransactionCategoryImpactTransaction {
	return {
		id: row.id,
		transactionDate: row.transactionDate,
		bookingDate: row.bookingDate,
		displayDescription: row.displayDescription,
		amount: row.amount,
		currency: row.currency,
		...toCategorizationFields(row),
	};
}

/** The stored categorization columns as the API reports them; a row categorization has not reached is PENDING. */
function toCategorizationFields(
	transaction: Pick<BankTransaction, 'category' | 'categoryStatus' | 'categorySource'>,
): Pick<BankTransactionResponse, 'category' | 'categoryStatus' | 'categorySource'> {
	return {
		category: (transaction.category as BankTransactionCategory | null) ?? null,
		categoryStatus: (transaction.categoryStatus ?? 'PENDING') as BankTransactionCategorizationStatus,
		categorySource: (transaction.categorySource as BankTransactionCategorizationSource | null) ?? null,
	};
}

function later(day: string | undefined, other: string | null): string | null {
	return day !== undefined && (other === null || day > other) ? day : other;
}

function earlier(day: string | undefined, other: string): string {
	return day !== undefined && day < other ? day : other;
}
