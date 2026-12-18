import {Body, Controller, Get, HttpCode, Param, Patch, Query, UseInterceptors} from '@nestjs/common';
import type {
	RecurringChanges,
	RecurringSeriesLists,
	RecurringSummary,
	ReportScope,
	ScopedRecurringSeriesLists,
	ScopedRecurringSummary,
} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {RecurringChangesService} from '../recurring/recurring-changes.service';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
import {ReportScopeService} from '../services/report-scope.service';
import {type ScopedReport} from '../summary/report-scope';
import {periodEnd} from '../summary/spending-comparison';
import {
	RecurringChangesQueryDto,
	RecurringContinuationUpdateDto,
	RecurringSeriesHiddenUpdateDto,
} from './dtos/recurring-series.dto';
import {ScopableRecurringSeriesQueryDto} from './dtos/report-scope-query.dto';
import {SeriesKeyPipe} from './pipes/series-key.pipe';
import {TotalsCurrencyInterceptor} from './totals-currency.interceptor';

@UseInterceptors(TotalsCurrencyInterceptor)
@Controller('recurring-series')
export class RecurringSeriesController {
	constructor(
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly recurringChangesService: RecurringChangesService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	@Get()
	@TokenReadable()
	async findAll(
		@CurrentAccount() account: Account,
		@Query() {asOf, scope}: ScopableRecurringSeriesQueryDto,
	): Promise<RecurringSeriesLists | ScopedRecurringSeriesLists> {
		if (!scope) return this.recurringSeriesService.list(account, asOf);
		const report = await this.reportScopeService.scoped(account, scope, asOf);
		return {
			...(await this.recurringSeriesService.list(account, asOf, report.bankAccountIds)),
			scope: describeMonth(report, asOf),
		};
	}

	@Get('summary')
	@TokenReadable()
	async summary(
		@CurrentAccount() account: Account,
		@Query() {asOf, scope}: ScopableRecurringSeriesQueryDto,
	): Promise<RecurringSummary | ScopedRecurringSummary> {
		if (!scope) return this.recurringSeriesService.summary(account, asOf);
		const report = await this.reportScopeService.scoped(account, scope, asOf);
		return {
			...(await this.recurringSeriesService.summary(account, asOf, report.bankAccountIds)),
			scope: describeMonth(report, asOf),
		};
	}

	@Get('changes')
	@TokenReadable()
	getChanges(
		@CurrentAccount() account: Account,
		@Query() query: RecurringChangesQueryDto,
	): Promise<RecurringChanges> {
		return this.recurringChangesService.getChanges(account, query);
	}

	@Patch(':key/hidden')
	@HttpCode(204)
	async updateHidden(
		@CurrentAccount() account: Account,
		@Param('key', SeriesKeyPipe) key: string,
		@Body() dto: RecurringSeriesHiddenUpdateDto,
	): Promise<void> {
		await this.recurringSeriesService.updateHidden(account.id, key, dto.hidden);
	}

	@Patch(':key/continuation')
	@HttpCode(204)
	async updateContinuation(
		@CurrentAccount() account: Account,
		@Param('key', SeriesKeyPipe) key: string,
		@Body() dto: RecurringContinuationUpdateDto,
	): Promise<void> {
		await this.recurringSeriesService.updateContinuation(account.id, key, dto.linked);
	}
}

/** What a scoped report counts of the calendar month of `asOf`, the month the lists' figures are for. */
function describeMonth(report: ScopedReport, asOf: string): ReportScope {
	const start = `${asOf.slice(0, 7)}-01`;
	return report.describe({start, end: periodEnd(start, 'month')});
}
