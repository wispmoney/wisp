import {Injectable} from '@nestjs/common';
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
	BankTransactionsQuery,
	BankTransactionsResponse,
	ReportScopeQuery,
	ScopedBankTransactionsResponse,
} from '@wisp/contracts';
import {UNKNOWN_BANK} from '@wisp/contracts';
import {EntityManager, Repository} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {DEFAULT_PAGE_INDEX, DEFAULT_PAGE_SIZE} from '@core/pagination/pagination.constants';
import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {transactionBank} from '../bank-identity';
import {toBankTransactionDirection} from '../bank-transaction-direction';
import {getBankTransactionCashFlowTreatment, sqlHiddenAccount} from '../bank-transaction-row-rules';
import {BANK_TRANSACTION_TYPES} from '../bank-transaction-type';
import {BankTransaction} from '../bank-transaction.entity';
import {ManualCategoryService} from '../categorization/manual-category.service';
import {findOwnedConnection} from '../connections/find-owned-connection';
import {
	type Correction,
	type CorrectionSave,
	type SavedCorrection,
	leaveEditedRowsOutOfUndo,
	lockOwnerCorrections,
	recordCorrection,
} from '../corrections/correction-records';
import {CorrectionSaveService} from '../corrections/correction-save.service';
import {transactionNotFound} from '../errors/banking.error';
import {findExportedTransactions, toTransactionsCsv} from '../export/transactions-csv';
import {MerchantLogoService} from '../merchant-logos/merchant-logo.service';
import type {OwnTransferOverride} from '../own-transfer/own-transfer-detection';
import {OwnTransferService} from '../own-transfer/own-transfer.service';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
import type {Report} from '../reports/report-scope';
import {type ReportOwner, ReportScopeService, reportPeriod, scopePeriod} from '../reports/report-scope.service';
import {TagService} from '../tags/tag.service';
import {AccountHistoryWriterService} from './account-history-writer.service';
import {
	SQL_MERCHANT_GROUP,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	filterDates,
	limitToReportAccounts,
} from './bank-transaction-filters';
import type {BulkSelection} from './bulk-selection';
import {findSelectedTransactions, resolveBulkSelection} from './bulk-selection';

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
		private readonly correctionSaves: CorrectionSaveService,
	) {}

	async findScoped(
		owner: ReportOwner,
		{filter, ...query}: BankTransactionsQuery,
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
		queryParams: BankTransactionsQuery,
		bankAccountIds?: Report['bankAccountIds'],
	): Promise<BankTransactionsResponse> {
		const pageIndex = queryParams.pagination?.pageIndex ?? DEFAULT_PAGE_INDEX;
		const pageSize = queryParams.pagination?.pageSize ?? DEFAULT_PAGE_SIZE;
		const query = this.createResponseQuery(accountId);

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
			// Enable Banking: dates come without a time.
			.addOrderBy('transaction.createdAt', 'DESC')
			.addOrderBy('transaction.id', 'DESC')
			// TypeORM: `take` adds a distinct-id query.
			.offset(pageIndex * pageSize)
			.limit(pageSize);

		const [transactions, total] = await query.getManyAndCount();
		return {transactions: await this.toResponses(accountId, transactions), total};
	}

	async exportCsv(accountId: Account['id'], filter: BankTransactionsQuery['filter']): Promise<string> {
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

		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId)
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

	async findByIds(accountId: Account['id'], ids: readonly string[]): Promise<BankTransactionResponse[]> {
		if (ids.length === 0) return [];
		const transactions = await this.createResponseQuery(accountId)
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
		return this.recurringSeriesService.findByTransactionId({id: accountId}, id, asOf);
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
			transactions: await toCategoryImpactTransactions(
				this.bankTransactionRepository.manager,
				accountId,
				transactions,
			),
			total,
		};
	}

	async updateCategory(
		accountId: Account['id'],
		id: BankTransaction['id'],
		category: BankTransactionCategory,
		applyToTransactionIds: readonly string[] = [],
		save?: CorrectionSave,
	): Promise<BankTransactionCategoryUpdateResult> {
		const transaction = await this.findOwnedTransaction(accountId, id);
		const written = await this.manualCategoryService.setManualCategory(
			accountId,
			transaction,
			category,
			applyToTransactionIds,
			save,
		);
		if (!written) throw transactionNotFound();
		const row = written.repeated ? await this.findOwnedTransaction(accountId, id) : transaction;
		const [response] = await this.toResponses(accountId, [row]);
		return {...response, ...written.saved};
	}

	async updateOwnTransferOverride(
		accountId: Account['id'],
		id: BankTransaction['id'],
		override: OwnTransferOverride | null,
	): Promise<BankTransactionResponse> {
		const updated = await this.ownTransferService.updateOverride(accountId, id, override);
		if (!updated) throw transactionNotFound();
		return this.findById(accountId, id);
	}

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

	async updateBulkLeftOutOfTotals(
		accountId: Account['id'],
		selection: BulkSelection,
		leftOutOfTotals: boolean,
		save?: CorrectionSave,
	): Promise<BankTransactionBulkLeftOutOfTotalsResult> {
		return this.correctSelection(
			accountId,
			selection,
			{kind: 'LEFT_OUT_OF_TOTALS', leftOutOfTotals},
			(manager, ids) => writeLeftOutOfTotals(manager, accountId, ids, leftOutOfTotals),
			{save},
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
			const changedIds = await writeChangedColumn(manager, accountId, [id], 'note', note);
			await leaveEditedRowsOutOfUndo(manager, accountId, changedIds);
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

	async tagBulk(
		accountId: Account['id'],
		selection: BulkSelection,
		tagId: string,
		save?: CorrectionSave,
	): Promise<BankTransactionBulkTagResult> {
		return this.correctSelection(
			accountId,
			selection,
			{kind: 'TAG', tagId},
			(manager, ids) => this.tagService.tagTransactions(manager, accountId, ids, tagId),
			{save, assertAllowed: () => this.tagService.assertOwned(accountId, [tagId])},
		);
	}

	// apps/api/docs/corrections-and-undo.md, "Locks": owner edits other than undo and bulk category take no sync lease, so they never wait for a sync.
	private async correctSelection(
		accountId: Account['id'],
		selection: BulkSelection,
		correction: Correction,
		write: (manager: EntityManager, transactionIds: readonly string[]) => Promise<string[]>,
		{save, assertAllowed}: {save?: CorrectionSave; assertAllowed?: () => Promise<void>},
	): Promise<SavedCorrection> {
		const reads = this.bankTransactionRepository.manager;
		const planned = await this.correctionSaves.chooseUnlessSaved(reads, accountId, save, async () => {
			await assertAllowed?.();
			const resolved = await resolveBulkSelection(this.recurringSeriesService, accountId, selection);
			await findSelectedTransactions(reads, accountId, resolved);
			return resolved;
		});
		if (planned.saved) return planned.saved;
		const resolved = planned.chosen;
		return this.accountHistoryWriter.write(accountId, {}, async ({manager}) => {
			await lockOwnerCorrections(manager, accountId);
			const savedBefore = await this.correctionSaves.findSaved(manager, accountId, save);
			if (savedBefore) return savedBefore;
			const selected = await findSelectedTransactions(manager, accountId, resolved);
			const changedIds = await write(
				manager,
				selected.map(({id}) => id),
			);
			return recordCorrection(
				manager,
				accountId,
				correction,
				changedIds.map((transactionId) => ({transactionId})),
				{save},
			);
		});
	}

	private async findOwnedTransaction(accountId: Account['id'], id: BankTransaction['id']) {
		const transaction = await this.createResponseQuery(accountId)
			.andWhere('transaction.id = :transactionId', {transactionId: id})
			.getOne();
		if (!transaction) throw transactionNotFound();
		return transaction;
	}

	private createResponseQuery(accountId: Account['id']) {
		return this.bankTransactionRepository
			.createQueryBuilder('transaction')
			.innerJoinAndSelect('transaction.bankAccount', 'bankAccount')
			.innerJoinAndSelect('bankAccount.bankConnection', 'connection')
			.innerJoin('connection.account', 'account')
			.leftJoinAndSelect('transaction.ownTransferCounterpart', 'counterpart')
			.leftJoinAndSelect('counterpart.bankAccount', 'counterpartBankAccount')
			.leftJoinAndSelect('counterpartBankAccount.bankConnection', 'counterpartConnection')
			.leftJoinAndSelect('transaction.currencyExchangeCounterpart', 'exchangeCounterpart')
			.leftJoinAndSelect('exchangeCounterpart.bankAccount', 'exchangeCounterpartBankAccount')
			.leftJoinAndSelect('exchangeCounterpartBankAccount.bankConnection', 'exchangeCounterpartConnection')
			.where('account.id = :accountId', {accountId});
	}

	private async toResponses(
		accountId: Account['id'],
		transactions: BankTransaction[],
	): Promise<BankTransactionResponse[]> {
		const ids = transactions.map(({id}) => id);
		const [logos, groups, tags, recurring] = await Promise.all([
			this.merchantLogoService.getLogoUrls(accountId, transactions),
			this.findMerchantGroupIds(accountId, transactions),
			this.tagService.findForTransactions(accountId, ids),
			this.recurringSeriesService.findRecurringAmong(accountId, ids),
		]);
		return transactions.map((transaction) => ({
			...this.toResponse(transaction, logos.get(transaction.id) ?? null, groups.get(transaction.id) ?? null),
			tags: tags.get(transaction.id) ?? [],
			recurring: recurring.has(transaction.id),
		}));
	}

	private async findMerchantGroupIds(
		accountId: Account['id'],
		transactions: readonly BankTransaction[],
	): Promise<Map<string, string>> {
		const ids = transactions.filter((transaction) => transaction.merchantKey).map(({id}) => id);
		if (ids.length === 0) return new Map();
		const rows = await createOwnerScopedQuery(this.bankTransactionRepository, accountId)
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
	): Omit<BankTransactionResponse, 'tags' | 'recurring'> {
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
			bankName: transactionBank(transaction) ?? UNKNOWN_BANK,
			bankCountry: transaction.bankAccount.bankConnection.aspspCountry,
			...toAccountNameFields(transaction.bankAccount),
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
			bankAccountId: counterpart.bankAccount.id,
			bankName: transactionBank(counterpart) ?? UNKNOWN_BANK,
			...toAccountNameFields(counterpart.bankAccount),
			amount: counterpart.amount,
			currency: counterpart.currency,
			bookingDate: datesFromBank(counterpart).bookingDate,
		};
	}

	private toSharedResponseFields(transaction: BankTransaction, merchantLogoUrl: string | null) {
		const direction = toBankTransactionDirection(transaction.creditDebitIndicator);
		return {
			id: transaction.id,
			...datesFromBank(transaction),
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
			cashFlowTreatment: getBankTransactionCashFlowTreatment(transaction, direction),
			categoryConfidence: transaction.categoryConfidence,
			categorySuggestions: transaction.categorySuggestions ?? [],
			merchantCategoryCode: transaction.merchantCategoryCode,
			remittanceInformation: transaction.remittanceInformation,
		};
	}
}

function toAccountNameFields(bankAccount: BankAccount) {
	return {
		bankAccountName: bankAccount.name,
		bankAccountAlias: bankAccount.alias,
		bankAccountDetails: bankAccount.details,
		bankAccountType: bankAccount.cashAccountType,
	};
}

function datesFromBank(
	transaction: Pick<BankTransaction, 'bookingDate' | 'bookingDateFilled' | 'valueDate' | 'valueDateFilled'>,
): Pick<BankTransactionResponse, 'bookingDate' | 'valueDate'> {
	return {
		bookingDate: transaction.bookingDateFilled ? null : transaction.bookingDate,
		valueDate: transaction.valueDateFilled ? null : transaction.valueDate,
	};
}

function writeLeftOutOfTotals(
	manager: EntityManager,
	accountId: Account['id'],
	ids: readonly string[],
	leftOutOfTotals: boolean,
): Promise<string[]> {
	return writeChangedColumn(manager, accountId, ids, 'leftOutOfTotals', leftOutOfTotals);
}

async function writeChangedColumn<Column extends 'note' | 'leftOutOfTotals'>(
	manager: EntityManager,
	accountId: Account['id'],
	ids: readonly string[],
	column: Column,
	value: BankTransaction[Column],
): Promise<string[]> {
	const result = await manager
		.createQueryBuilder()
		.update(BankTransaction)
		.set({...KEEP_UPDATED_AT, [column]: value})
		.where('"id" = ANY(:ids::uuid[])', {ids})
		.andWhere(ownedBankAccountSql(':accountId'), {accountId})
		.andWhere(`"${column}" IS DISTINCT FROM :value`, {value})
		.returning('"id"')
		.execute();
	return (result.raw as Array<{id: string}>).map(({id}) => id);
}

export async function toCategoryImpactTransactions(
	manager: EntityManager,
	accountId: Account['id'],
	rows: readonly BankTransaction[],
): Promise<BankTransactionCategoryImpactTransaction[]> {
	const hiddenAccounts = await manager
		.getRepository(BankAccount)
		.createQueryBuilder('bankAccount')
		.select('bankAccount.id')
		.where(ownedBankAccountSql(':accountId', '"bankAccount"."id"'), {accountId})
		.andWhere(sqlHiddenAccount('"bankAccount"'))
		.getMany();
	const hiddenIds = new Set(hiddenAccounts.map(({id}) => id));
	return rows.map((row) => ({
		id: row.id,
		date: row.date,
		transactionDate: row.transactionDate,
		bookingDate: row.bookingDate,
		displayDescription: row.displayDescription,
		amount: row.amount,
		currency: row.currency,
		amountInBaseCurrency: row.amountInBaseCurrency,
		leftOutOfTotals: row.leftOutOfTotals,
		bankAccountHidden: hiddenIds.has(row.bankAccountId),
		...toCategorizationFields(row),
	}));
}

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
