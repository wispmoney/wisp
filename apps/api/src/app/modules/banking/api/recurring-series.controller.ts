import {Body, Controller, Get, HttpCode, Param, Patch, Query, UseInterceptors} from '@nestjs/common';
import type {
	RecurringChanges,
	RecurringExpectedPayments,
	RecurringSeriesLists,
	RecurringSummary,
	ScopedRecurringExpectedPayments,
	ScopedRecurringSeriesLists,
	ScopedRecurringSummary,
} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {RecurringChangesService} from '../recurring/recurring-changes.service';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
import {
	RecurringChangesQueryDto,
	RecurringContinuationUpdateDto,
	RecurringSeriesHiddenUpdateDto,
} from './dtos/recurring-series.dto';
import {ScopableRecurringExpectedQueryDto, ScopableRecurringSeriesQueryDto} from './dtos/report-scope-query.dto';
import {SeriesKeyPipe} from './pipes/series-key.pipe';
import {TotalsCurrencyInterceptor} from './totals-currency.interceptor';

@UseInterceptors(TotalsCurrencyInterceptor)
@Controller('recurring-series')
export class RecurringSeriesController {
	constructor(
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly recurringChangesService: RecurringChangesService,
	) {}

	@Get()
	@TokenReadable()
	findAll(
		@CurrentAccount() account: Account,
		@Query() {asOf, scope}: ScopableRecurringSeriesQueryDto,
	): Promise<RecurringSeriesLists | ScopedRecurringSeriesLists> {
		return this.recurringSeriesService.list(account, asOf, scope);
	}

	@Get('summary')
	@TokenReadable()
	summary(
		@CurrentAccount() account: Account,
		@Query() {asOf, scope}: ScopableRecurringSeriesQueryDto,
	): Promise<RecurringSummary | ScopedRecurringSummary> {
		return this.recurringSeriesService.summary(account, asOf, scope);
	}

	@Get('expected')
	@TokenReadable()
	expected(
		@CurrentAccount() account: Account,
		@Query() {scope, ...query}: ScopableRecurringExpectedQueryDto,
	): Promise<RecurringExpectedPayments | ScopedRecurringExpectedPayments> {
		return this.recurringSeriesService.expected(account, query, scope);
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
