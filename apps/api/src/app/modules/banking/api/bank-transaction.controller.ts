import {Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query, Res, UseInterceptors} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {
	type BankBalanceTrendQuery,
	type BankTransaction,
	BankTransactionBreakdown,
	type BankTransactionBreakdownQuery,
	BankTransactionBulkCategoryPreview,
	type BankTransactionBulkCategoryPreviewRequest,
	BankTransactionBulkCategoryResult,
	type BankTransactionBulkCategoryUpdate,
	BankTransactionBulkLeftOutOfTotalsResult,
	type BankTransactionBulkLeftOutOfTotalsUpdate,
	BankTransactionBulkTagResult,
	type BankTransactionBulkTagUpdate,
	type BankTransactionCashFlowQuery,
	type BankTransactionCategoryImpact,
	type BankTransactionCategoryImpactQuery,
	type BankTransactionCategoryUpdate,
	type BankTransactionCategoryUpdateResult,
	type BankTransactionCounts,
	type BankTransactionDayTotals,
	type BankTransactionLeftOutOfTotalsUpdate,
	type BankTransactionNoteUpdate,
	type BankTransactionOwnTransferUpdate,
	type BankTransactionRecurring,
	type BankTransactionReviewCounts,
	type BankTransactionSummaryQuery,
	type BankTransactionTagsUpdate,
	type BankTransactionTotals,
	type BankTransactionTotalsQuery,
	type BankTransactionUndoResult,
	type BankTransactionsQuery,
	type BankTransactionsResponse,
	type HomeReadQuery,
	type OneOffPurchasesQuery,
	type PeriodScopable,
	type PeriodSpendingQuery,
	type RecurringSeriesQuery,
	type ReportPeriodQuery,
	type Scopable,
	type ScopableBankTransactionsQuery,
	type ScopedBankBalanceTrend,
	type ScopedBankTransactionBreakdown,
	type ScopedBankTransactionCashFlow,
	type ScopedBankTransactionSummary,
	type ScopedBankTransactionsResponse,
	type ScopedOneOffPurchases,
	type ScopedPeriodSpending,
	type ScopedSpendingPace,
	type ScopedStandsOut,
	bankTransactionBulkCategoryPreviewRequestSchema,
	bankTransactionBulkCategoryUpdateSchema,
	bankTransactionBulkLeftOutOfTotalsUpdateSchema,
	bankTransactionBulkTagUpdateSchema,
	bankTransactionCategoryImpactQuerySchema,
	bankTransactionCategoryUpdateSchema,
	bankTransactionLeftOutOfTotalsUpdateSchema,
	bankTransactionNoteUpdateSchema,
	bankTransactionOwnTransferUpdateSchema,
	bankTransactionTagsUpdateSchema,
	bankTransactionTotalsQuerySchema,
	bankTransactionsQuerySchema,
	recurringSeriesQuerySchema,
	scopableBalanceTrendQuerySchema,
	scopableBreakdownQuerySchema,
	scopableCashFlowQuerySchema,
	scopableHomeReadQuerySchema,
	scopableOneOffPurchasesQuerySchema,
	scopablePeriodSpendingQuerySchema,
	scopableSummaryQuerySchema,
	transactionsScopeQuerySchema,
} from '@wisp/contracts';
import {Response} from 'express';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {correctionSave} from '../corrections/correction-save.service';
import {CorrectionUndoService} from '../corrections/correction-undo.service';
import {BankTransactionSummaryService} from '../reports/bank-transaction-summary.service';
import {OneOffPurchaseService} from '../reports/one-off-purchase.service';
import {StandsOutService} from '../reports/stands-out.service';
import {BankTransactionHistoryService} from '../transactions/bank-transaction-history.service';
import {BankTransactionService} from '../transactions/bank-transaction.service';
import {BulkCategoryService} from '../transactions/bulk-category.service';
import {toBulkSelection} from '../transactions/bulk-selection';
import {BROWSING_THROTTLE} from './constants/throttle.constants';
import {UUID_PIPE} from './pipes/uuid.pipe';
import {TotalsCurrencyInterceptor} from './totals-currency.interceptor';

const TRANSACTIONS_QUERY = new ZodValidationPipe(bankTransactionsQuerySchema);
const TOTALS_QUERY = new ZodValidationPipe(bankTransactionTotalsQuerySchema);

@UseInterceptors(TotalsCurrencyInterceptor)
@Controller('bank-transactions')
export class BankTransactionController {
	constructor(
		private readonly bankTransactionService: BankTransactionService,
		private readonly bankTransactionSummaryService: BankTransactionSummaryService,
		private readonly bankTransactionHistoryService: BankTransactionHistoryService,
		private readonly bulkCategoryService: BulkCategoryService,
		private readonly correctionUndoService: CorrectionUndoService,
		private readonly oneOffPurchaseService: OneOffPurchaseService,
		private readonly standsOutService: StandsOutService,
	) {}

	@Get()
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	findAll(
		@CurrentAccount() account: Account,
		@Query(TRANSACTIONS_QUERY) query: BankTransactionsQuery,
		@Query(new ZodValidationPipe(transactionsScopeQuerySchema))
		{scope, asOf}: Pick<ScopableBankTransactionsQuery, 'scope' | 'asOf'>,
	): Promise<BankTransactionsResponse | ScopedBankTransactionsResponse> {
		if (scope && asOf) return this.bankTransactionService.findScoped(account, query, scope, asOf);
		return this.bankTransactionService.findAll(account.id, query);
	}

	// NestJS: routes match in declaration order.
	@Get('totals')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getTotals(
		@CurrentAccount() account: Account,
		@Query(TOTALS_QUERY) query: BankTransactionTotalsQuery,
	): Promise<BankTransactionTotals> {
		return this.bankTransactionSummaryService.getTotals(account, query);
	}

	@Get('export')
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	async exportCsv(
		@CurrentAccount() account: Account,
		@Query(TOTALS_QUERY) query: BankTransactionTotalsQuery,
		@Res() response: Response,
	): Promise<void> {
		const csv = await this.bankTransactionService.exportCsv(account.id, query.filter);
		response
			.status(200)
			.type('text/csv; charset=utf-8')
			.attachment(`wisp-transactions-${new Date().toISOString().slice(0, 10)}.csv`)
			.send(csv);
	}

	@Get('day-totals')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getDayTotals(
		@CurrentAccount() account: Account,
		@Query(TOTALS_QUERY) query: BankTransactionTotalsQuery,
	): Promise<BankTransactionDayTotals> {
		return this.bankTransactionSummaryService.getDayTotals(account, query);
	}

	@Get('summary')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getSummary(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableSummaryQuerySchema))
		query: PeriodScopable<BankTransactionSummaryQuery, 'month'>,
	): Promise<ScopedBankTransactionSummary> {
		return this.bankTransactionSummaryService.getSummary(account, query);
	}

	@Get('period-spending')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getPeriodSpending(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopablePeriodSpendingQuerySchema))
		query: PeriodScopable<PeriodSpendingQuery, keyof ReportPeriodQuery>,
	): Promise<ScopedPeriodSpending> {
		return this.bankTransactionSummaryService.getPeriodSpending(account, query);
	}

	@Get('spending-pace')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getSpendingPace(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableHomeReadQuerySchema)) query: Scopable<HomeReadQuery>,
	): Promise<ScopedSpendingPace> {
		return this.bankTransactionSummaryService.getSpendingPace(account, query);
	}

	@Get('stands-out')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getStandsOut(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableHomeReadQuerySchema)) query: Scopable<HomeReadQuery>,
	): Promise<ScopedStandsOut> {
		return this.standsOutService.getStandsOut(account, query);
	}

	@Get('one-off-purchases')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getOneOffPurchases(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableOneOffPurchasesQuerySchema))
		query: PeriodScopable<OneOffPurchasesQuery, keyof ReportPeriodQuery>,
	): Promise<ScopedOneOffPurchases> {
		return this.oneOffPurchaseService.getOneOffPurchases(account, query);
	}

	@Get('cash-flow')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getCashFlow(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableCashFlowQuerySchema))
		query: PeriodScopable<BankTransactionCashFlowQuery, 'from' | 'to'>,
	): Promise<ScopedBankTransactionCashFlow> {
		return this.bankTransactionSummaryService.getCashFlow(account, query);
	}

	@Get('balance-trend')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getBalanceTrend(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableBalanceTrendQuerySchema))
		query: PeriodScopable<BankBalanceTrendQuery, 'from' | 'to'>,
	): Promise<ScopedBankBalanceTrend> {
		return this.bankTransactionSummaryService.getBalanceTrend(account, query);
	}

	@Get('breakdown')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getBreakdown(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableBreakdownQuerySchema))
		query: PeriodScopable<BankTransactionBreakdownQuery, 'from' | 'to'>,
	): Promise<BankTransactionBreakdown | ScopedBankTransactionBreakdown> {
		return this.bankTransactionHistoryService.getBreakdown(account, query);
	}

	@Get('review-counts')
	@TokenReadable()
	getReviewCounts(@CurrentAccount() account: Account): Promise<BankTransactionReviewCounts> {
		return this.bankTransactionSummaryService.getReviewCounts(account.id);
	}

	@Get('counts')
	@TokenReadable()
	getCounts(@CurrentAccount() account: Account): Promise<BankTransactionCounts> {
		return this.bankTransactionSummaryService.getCounts(account.id);
	}

	@Get(':id')
	@TokenReadable()
	findOne(@CurrentAccount() account: Account, @Param('id', UUID_PIPE) id: string): Promise<BankTransaction> {
		return this.bankTransactionService.findById(account.id, id);
	}

	@Get(':id/recurring')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	async getRecurring(
		@CurrentAccount() account: Account,
		@Param('id', UUID_PIPE) id: string,
		@Query(new ZodValidationPipe(recurringSeriesQuerySchema)) query: RecurringSeriesQuery,
		@Res() response: Response,
	): Promise<BankTransactionRecurring | null> {
		const recurring = await this.bankTransactionService.getRecurring(account.id, id, query.asOf);
		// NestJS: a null return sends an empty body.
		response.json(recurring);
		return recurring;
	}

	@Post('bulk-category/preview')
	@HttpCode(200)
	previewBulkCategory(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(bankTransactionBulkCategoryPreviewRequestSchema))
		dto: BankTransactionBulkCategoryPreviewRequest,
	): Promise<BankTransactionBulkCategoryPreview> {
		return this.bulkCategoryService.preview(account.id, toBulkSelection(dto), dto.category);
	}

	@Patch('bulk-category')
	updateBulkCategory(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(bankTransactionBulkCategoryUpdateSchema)) dto: BankTransactionBulkCategoryUpdate,
	): Promise<BankTransactionBulkCategoryResult> {
		return this.bulkCategoryService.update(
			account.id,
			toBulkSelection(dto),
			dto.category,
			dto.scope,
			correctionSave('bulk-category', dto),
		);
	}

	@Patch('bulk-left-out-of-totals')
	updateBulkLeftOutOfTotals(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(bankTransactionBulkLeftOutOfTotalsUpdateSchema))
		dto: BankTransactionBulkLeftOutOfTotalsUpdate,
	): Promise<BankTransactionBulkLeftOutOfTotalsResult> {
		return this.bankTransactionService.updateBulkLeftOutOfTotals(
			account.id,
			toBulkSelection(dto),
			dto.leftOutOfTotals,
			correctionSave('bulk-left-out-of-totals', dto),
		);
	}

	@Patch('bulk-tag')
	tagBulk(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(bankTransactionBulkTagUpdateSchema)) dto: BankTransactionBulkTagUpdate,
	): Promise<BankTransactionBulkTagResult> {
		return this.bankTransactionService.tagBulk(
			account.id,
			toBulkSelection(dto),
			dto.tagId,
			correctionSave('bulk-tag', dto),
		);
	}

	@Post('undo/:undoId')
	@HttpCode(200)
	undoCorrection(
		@CurrentAccount() account: Account,
		@Param('undoId', UUID_PIPE) undoId: string,
	): Promise<BankTransactionUndoResult> {
		return this.correctionUndoService.undo(account.id, undoId);
	}

	@Patch(':id/note')
	updateNote(
		@CurrentAccount() account: Account,
		@Param('id', UUID_PIPE) id: string,
		@Body(new ZodValidationPipe(bankTransactionNoteUpdateSchema)) dto: BankTransactionNoteUpdate,
	): Promise<BankTransaction> {
		return this.bankTransactionService.updateNote(account.id, id, dto.note);
	}

	@Put(':id/tags')
	updateTags(
		@CurrentAccount() account: Account,
		@Param('id', UUID_PIPE) id: string,
		@Body(new ZodValidationPipe(bankTransactionTagsUpdateSchema)) dto: BankTransactionTagsUpdate,
	): Promise<BankTransaction> {
		return this.bankTransactionService.updateTags(account.id, id, dto.tagIds);
	}

	@Get(':id/category-impact')
	getCategoryImpact(
		@CurrentAccount() account: Account,
		@Param('id', UUID_PIPE) id: string,
		@Query(new ZodValidationPipe(bankTransactionCategoryImpactQuerySchema))
		query: BankTransactionCategoryImpactQuery,
	): Promise<BankTransactionCategoryImpact> {
		return this.bankTransactionService.getCategoryImpact(account.id, id, query.category);
	}

	@Patch(':id/category')
	updateCategory(
		@CurrentAccount() account: Account,
		@Param('id', UUID_PIPE) id: string,
		@Body(new ZodValidationPipe(bankTransactionCategoryUpdateSchema)) dto: BankTransactionCategoryUpdate,
	): Promise<BankTransactionCategoryUpdateResult> {
		return this.bankTransactionService.updateCategory(
			account.id,
			id,
			dto.category,
			dto.applyToTransactionIds,
			correctionSave('category', {...dto, id}),
		);
	}

	@Patch(':id/left-out-of-totals')
	updateLeftOutOfTotals(
		@CurrentAccount() account: Account,
		@Param('id', UUID_PIPE) id: string,
		@Body(new ZodValidationPipe(bankTransactionLeftOutOfTotalsUpdateSchema))
		dto: BankTransactionLeftOutOfTotalsUpdate,
	): Promise<BankTransaction> {
		return this.bankTransactionService.updateLeftOutOfTotals(account.id, id, dto.leftOutOfTotals);
	}

	@Patch(':id/own-transfer')
	updateOwnTransfer(
		@CurrentAccount() account: Account,
		@Param('id', UUID_PIPE) id: string,
		@Body(new ZodValidationPipe(bankTransactionOwnTransferUpdateSchema)) dto: BankTransactionOwnTransferUpdate,
	): Promise<BankTransaction> {
		return this.bankTransactionService.updateOwnTransferOverride(account.id, id, dto.override);
	}
}
