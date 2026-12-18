import {
	Body,
	Controller,
	Get,
	HttpCode,
	Param,
	ParseUUIDPipe,
	Patch,
	Post,
	Put,
	Query,
	Res,
	UseInterceptors,
} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import type {
	BankBalanceTrend,
	BankTransaction,
	BankTransactionBreakdown,
	BankTransactionBulkCategoryPreview,
	BankTransactionBulkCategoryResult,
	BankTransactionBulkLeftOutOfTotalsResult,
	BankTransactionBulkTagResult,
	BankTransactionCashFlow,
	BankTransactionCategoryImpact,
	BankTransactionCategoryUpdateResult,
	BankTransactionCounts,
	BankTransactionDayTotals,
	BankTransactionRecurring,
	BankTransactionReviewCounts,
	BankTransactionSummary,
	BankTransactionTotals,
	BankTransactionUndoResult,
	BankTransactionsResponse,
	OneOffPurchases,
	PeriodSpending,
	ScopedBankBalanceTrend,
	ScopedBankTransactionBreakdown,
	ScopedBankTransactionCashFlow,
	ScopedBankTransactionSummary,
	ScopedBankTransactionsResponse,
	ScopedOneOffPurchases,
	ScopedPeriodSpending,
	ScopedSpendingPace,
	ScopedStandsOut,
	SpendingPace,
	StandsOut,
} from '@wisp/contracts';
import {Response} from 'express';

import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {CorrectionUndoService} from '../corrections/correction-undo.service';
import {BankTransactionHistoryService} from '../services/bank-transaction-history.service';
import {BankTransactionSummaryService} from '../services/bank-transaction-summary.service';
import {BankTransactionService} from '../services/bank-transaction.service';
import {BulkCategoryService} from '../services/bulk-category.service';
import {OneOffPurchaseService} from '../services/one-off-purchase.service';
import {StandsOutService} from '../services/stands-out.service';
import {BROWSING_THROTTLE} from './constants/throttle.constants';
import {
	BankTransactionBulkCategoryPreviewDto,
	BankTransactionBulkCategoryUpdateDto,
} from './dtos/bank-transaction-bulk-category.dto';
import {toBulkSelection} from './dtos/bank-transaction-bulk-selection.dto';
import {BankTransactionCategoryImpactQueryDto} from './dtos/bank-transaction-category-impact.dto';
import {BankTransactionCategoryUpdateDto} from './dtos/bank-transaction-category-update.dto';
import {
	BankTransactionBulkLeftOutOfTotalsUpdateDto,
	BankTransactionLeftOutOfTotalsUpdateDto,
} from './dtos/bank-transaction-left-out-of-totals.dto';
import {BankTransactionOwnTransferUpdateDto} from './dtos/bank-transaction-own-transfer-update.dto';
import {BankTransactionTotalsQueryDto} from './dtos/bank-transaction-query.dto';
import {
	BankTransactionBulkTagUpdateDto,
	BankTransactionNoteUpdateDto,
	BankTransactionTagsUpdateDto,
} from './dtos/notes-and-tags.dto';
import {RecurringSeriesQueryDto} from './dtos/recurring-series.dto';
import {
	ScopableBalanceTrendQueryDto,
	ScopableBreakdownQueryDto,
	ScopableCashFlowQueryDto,
	ScopableOneOffPurchasesQueryDto,
	ScopablePeriodSpendingQueryDto,
	ScopableSpendingPaceQueryDto,
	ScopableStandsOutQueryDto,
	ScopableSummaryQueryDto,
	ScopableTransactionsQueryDto,
} from './dtos/report-scope-query.dto';
import {TotalsCurrencyInterceptor} from './totals-currency.interceptor';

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
		@Query() {scope, asOf, ...query}: ScopableTransactionsQueryDto,
	): Promise<BankTransactionsResponse | ScopedBankTransactionsResponse> {
		// Validation requires `asOf` beside a scope.
		if (scope && asOf) return this.bankTransactionService.findScoped(account.id, query, scope, asOf);
		return this.bankTransactionService.findAll(account.id, query);
	}

	// Declared before `:id` so these paths are not parsed as transaction ids.
	@Get('totals')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getTotals(
		@CurrentAccount() account: Account,
		@Query() query: BankTransactionTotalsQueryDto,
	): Promise<BankTransactionTotals> {
		return this.bankTransactionSummaryService.getTotals(account, query);
	}

	/** The Transactions list's filter as Wisp's own CSV, downloaded as a file. */
	@Get('export')
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	async exportCsv(
		@CurrentAccount() account: Account,
		@Query() query: BankTransactionTotalsQueryDto,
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
		@Query() query: BankTransactionTotalsQueryDto,
	): Promise<BankTransactionDayTotals> {
		return this.bankTransactionSummaryService.getDayTotals(account, query);
	}

	@Get('summary')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getSummary(
		@CurrentAccount() account: Account,
		@Query() query: ScopableSummaryQueryDto,
	): Promise<BankTransactionSummary | ScopedBankTransactionSummary> {
		return this.bankTransactionSummaryService.getSummary(account, query);
	}

	@Get('period-spending')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getPeriodSpending(
		@CurrentAccount() account: Account,
		@Query() query: ScopablePeriodSpendingQueryDto,
	): Promise<PeriodSpending | ScopedPeriodSpending> {
		return this.bankTransactionSummaryService.getPeriodSpending(account, query);
	}

	@Get('spending-pace')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getSpendingPace(
		@CurrentAccount() account: Account,
		@Query() query: ScopableSpendingPaceQueryDto,
	): Promise<SpendingPace | ScopedSpendingPace> {
		return this.bankTransactionSummaryService.getSpendingPace(account, query);
	}

	@Get('stands-out')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getStandsOut(
		@CurrentAccount() account: Account,
		@Query() query: ScopableStandsOutQueryDto,
	): Promise<StandsOut | ScopedStandsOut> {
		return this.standsOutService.getStandsOut(account, query);
	}

	@Get('one-off-purchases')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getOneOffPurchases(
		@CurrentAccount() account: Account,
		@Query() query: ScopableOneOffPurchasesQueryDto,
	): Promise<OneOffPurchases | ScopedOneOffPurchases> {
		return this.oneOffPurchaseService.getOneOffPurchases(account, query);
	}

	@Get('cash-flow')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getCashFlow(
		@CurrentAccount() account: Account,
		@Query() query: ScopableCashFlowQueryDto,
	): Promise<BankTransactionCashFlow | ScopedBankTransactionCashFlow> {
		return this.bankTransactionSummaryService.getCashFlow(account, query);
	}

	@Get('balance-trend')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getBalanceTrend(
		@CurrentAccount() account: Account,
		@Query() query: ScopableBalanceTrendQueryDto,
	): Promise<BankBalanceTrend | ScopedBankBalanceTrend> {
		return this.bankTransactionSummaryService.getBalanceTrend(account, query);
	}

	@Get('breakdown')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	getBreakdown(
		@CurrentAccount() account: Account,
		@Query() query: ScopableBreakdownQueryDto,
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
	findOne(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
	): Promise<BankTransaction> {
		return this.bankTransactionService.findById(account.id, id);
	}

	@Get(':id/recurring')
	@TokenReadable()
	@Throttle(BROWSING_THROTTLE)
	async getRecurring(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Query() query: RecurringSeriesQueryDto,
		@Res() response: Response,
	): Promise<BankTransactionRecurring | null> {
		const recurring = await this.bankTransactionService.getRecurring(account.id, id, query.asOf);
		// Nest's default null response is empty; this read's wire contract is JSON null.
		response.json(recurring);
		return recurring;
	}

	@Post('bulk-category/preview')
	@HttpCode(200)
	previewBulkCategory(
		@CurrentAccount() account: Account,
		@Body() dto: BankTransactionBulkCategoryPreviewDto,
	): Promise<BankTransactionBulkCategoryPreview> {
		return this.bulkCategoryService.preview(account.id, toBulkSelection(dto), dto.category);
	}

	@Patch('bulk-category')
	updateBulkCategory(
		@CurrentAccount() account: Account,
		@Body() dto: BankTransactionBulkCategoryUpdateDto,
	): Promise<BankTransactionBulkCategoryResult> {
		return this.bulkCategoryService.update(account.id, toBulkSelection(dto), dto.category, dto.scope);
	}

	@Patch('bulk-left-out-of-totals')
	updateBulkLeftOutOfTotals(
		@CurrentAccount() account: Account,
		@Body() dto: BankTransactionBulkLeftOutOfTotalsUpdateDto,
	): Promise<BankTransactionBulkLeftOutOfTotalsResult> {
		return this.bankTransactionService.updateBulkLeftOutOfTotals(
			account.id,
			toBulkSelection(dto),
			dto.leftOutOfTotals,
		);
	}

	@Patch('bulk-tag')
	tagBulk(
		@CurrentAccount() account: Account,
		@Body() dto: BankTransactionBulkTagUpdateDto,
	): Promise<BankTransactionBulkTagResult> {
		return this.bankTransactionService.tagBulk(account.id, toBulkSelection(dto), dto.tagId);
	}

	@Post('undo/:undoId')
	@HttpCode(200)
	undoCorrection(
		@CurrentAccount() account: Account,
		@Param('undoId', new ParseUUIDPipe({version: '4'})) undoId: string,
	): Promise<BankTransactionUndoResult> {
		return this.correctionUndoService.undo(account.id, undoId);
	}

	@Patch(':id/note')
	updateNote(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Body() dto: BankTransactionNoteUpdateDto,
	): Promise<BankTransaction> {
		return this.bankTransactionService.updateNote(account.id, id, dto.note);
	}

	@Put(':id/tags')
	updateTags(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Body() dto: BankTransactionTagsUpdateDto,
	): Promise<BankTransaction> {
		return this.bankTransactionService.updateTags(account.id, id, dto.tagIds);
	}

	@Get(':id/category-impact')
	getCategoryImpact(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Query() query: BankTransactionCategoryImpactQueryDto,
	): Promise<BankTransactionCategoryImpact> {
		return this.bankTransactionService.getCategoryImpact(account.id, id, query.category);
	}

	@Patch(':id/category')
	updateCategory(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Body() dto: BankTransactionCategoryUpdateDto,
	): Promise<BankTransactionCategoryUpdateResult> {
		return this.bankTransactionService.updateCategory(account.id, id, dto.category, dto.applyToTransactionIds);
	}

	@Patch(':id/left-out-of-totals')
	updateLeftOutOfTotals(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Body() dto: BankTransactionLeftOutOfTotalsUpdateDto,
	): Promise<BankTransaction> {
		return this.bankTransactionService.updateLeftOutOfTotals(account.id, id, dto.leftOutOfTotals);
	}

	@Patch(':id/own-transfer')
	updateOwnTransfer(
		@CurrentAccount() account: Account,
		@Param('id', new ParseUUIDPipe({version: '4'})) id: string,
		@Body() dto: BankTransactionOwnTransferUpdateDto,
	): Promise<BankTransaction> {
		return this.bankTransactionService.updateOwnTransferOverride(account.id, id, dto.override);
	}
}
