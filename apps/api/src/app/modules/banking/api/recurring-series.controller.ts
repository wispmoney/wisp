import {Body, Controller, Get, HttpCode, Param, Patch, Query, UseInterceptors} from '@nestjs/common';
import {
	type PeriodScopable,
	type RecurringChanges,
	type RecurringChangesQuery,
	type RecurringContinuationUpdate,
	type RecurringExpectedQuery,
	type RecurringSeriesCancelledUpdate,
	type RecurringSeriesHiddenUpdate,
	type RecurringSeriesQuery,
	type Scopable,
	type ScopedRecurringExpectedPayments,
	type ScopedRecurringSeriesLists,
	type ScopedRecurringSummary,
	recurringContinuationUpdateSchema,
	recurringSeriesCancelledUpdateSchema,
	recurringSeriesHiddenUpdateSchema,
	scopableRecurringChangesQuerySchema,
	scopableRecurringExpectedQuerySchema,
	scopableRecurringSeriesQuerySchema,
} from '@wisp/contracts';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {TokenReadable} from '@modules/auth/decorators/token-readable.decorator';

import {RecurringChangesService} from '../recurring/recurring-changes.service';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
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
		@Query(new ZodValidationPipe(scopableRecurringSeriesQuerySchema)) {asOf, scope}: Scopable<RecurringSeriesQuery>,
	): Promise<ScopedRecurringSeriesLists> {
		return this.recurringSeriesService.list(account, asOf, scope);
	}

	@Get('summary')
	@TokenReadable()
	summary(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableRecurringSeriesQuerySchema)) {asOf, scope}: Scopable<RecurringSeriesQuery>,
	): Promise<ScopedRecurringSummary> {
		return this.recurringSeriesService.summary(account, asOf, scope);
	}

	@Get('expected')
	@TokenReadable()
	expected(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableRecurringExpectedQuerySchema))
		{scope, ...query}: Scopable<RecurringExpectedQuery>,
	): Promise<ScopedRecurringExpectedPayments> {
		return this.recurringSeriesService.expected(account, query, scope);
	}

	@Get('changes')
	@TokenReadable()
	getChanges(
		@CurrentAccount() account: Account,
		@Query(new ZodValidationPipe(scopableRecurringChangesQuerySchema))
		query: PeriodScopable<RecurringChangesQuery, 'month'>,
	): Promise<RecurringChanges> {
		return this.recurringChangesService.getChanges(account, query);
	}

	@Patch(':key/hidden')
	@HttpCode(204)
	async updateHidden(
		@CurrentAccount() account: Account,
		@Param('key', SeriesKeyPipe) key: string,
		@Body(new ZodValidationPipe(recurringSeriesHiddenUpdateSchema)) dto: RecurringSeriesHiddenUpdate,
	): Promise<void> {
		await this.recurringSeriesService.updateHidden(account.id, key, dto.hidden);
	}

	@Patch(':key/cancelled')
	@HttpCode(204)
	async updateCancelled(
		@CurrentAccount() account: Account,
		@Param('key', SeriesKeyPipe) key: string,
		@Body(new ZodValidationPipe(recurringSeriesCancelledUpdateSchema)) dto: RecurringSeriesCancelledUpdate,
	): Promise<void> {
		await this.recurringSeriesService.updateCancelled(account.id, key, dto);
	}

	@Patch(':key/continuation')
	@HttpCode(204)
	async updateContinuation(
		@CurrentAccount() account: Account,
		@Param('key', SeriesKeyPipe) key: string,
		@Body(new ZodValidationPipe(recurringContinuationUpdateSchema)) dto: RecurringContinuationUpdate,
	): Promise<void> {
		await this.recurringSeriesService.updateContinuation(account.id, key, dto.linked);
	}
}
