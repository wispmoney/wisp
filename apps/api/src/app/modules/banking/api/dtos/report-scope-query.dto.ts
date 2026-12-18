import {applyDecorators} from '@nestjs/common';
import {
	type BankBalanceTrendQuery,
	type BankTransactionBreakdownQuery,
	type BankTransactionCashFlowQuery,
	type BankTransactionSummaryQuery,
	type HomeReadQuery,
	type MerchantGroupPeriodsQuery,
	type MerchantRankingQuery,
	type OneOffPurchasesQuery,
	PERIOD_INTERVALS,
	type PeriodInterval,
	type PeriodScopable,
	type PeriodSpendingQuery,
	REPORT_COUNT_THROUGH,
	REPORT_CUSTOM_PERIOD_MAX_DAYS,
	type RecurringExpectedQuery,
	type RecurringSeriesQuery,
	type ReportCountThrough,
	type ReportPeriodQuery,
	type ReportScopeQuery,
	type Scopable,
	type ScopableBankTransactionsQuery,
} from '@wisp/contracts';
import {Type} from 'class-transformer';
import {IsArray, IsIn, IsObject, IsOptional, IsUUID, ValidateBy, ValidateIf, ValidateNested} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {daysBetween} from '../../summary/calendar';
import {REPORT_CUSTOM_PERIOD_LENGTH} from '../constants/banking-messages.constants';
import {BankTransactionBreakdownQueryDto} from './bank-transaction-breakdown-query.dto';
import {BankBalanceTrendQueryDto, BankTransactionCashFlowQueryDto} from './bank-transaction-cash-flow-query.dto';
import {BankTransactionQueryDto} from './bank-transaction-query.dto';
import {BankTransactionSummaryQueryDto} from './bank-transaction-summary-query.dto';
import {HomeReadQueryDto} from './home-read-query.dto';
import {MerchantRankingQueryDto} from './merchant-query.dto';
import {OneOffPurchasesQueryDto} from './one-off-purchases-query.dto';
import {IsCustomPeriodEnd} from './period-query.dto';
import {PeriodSpendingQueryDto} from './period-spending-query.dto';
import {RecurringExpectedQueryDto, RecurringSeriesQueryDto} from './recurring-series.dto';

export class ReportScopeQueryDto implements ReportScopeQuery {
	@IsIn(REPORT_COUNT_THROUGH)
	countThrough: ReportCountThrough;

	@IsOptional()
	@IsArray()
	@IsUUID('4', {each: true})
	bankAccountIds?: string[];

	@ValidateIf(hasPeriod)
	@IsIn(PERIOD_INTERVALS)
	interval?: PeriodInterval;

	@ValidateIf(hasPeriod)
	@IsCalendarDate()
	period?: string;

	@IsCustomPeriodEnd()
	@ValidateBy(
		{
			name: 'customPeriodLength',
			validator: {
				validate: (to, args) => {
					const {period} = args?.object as ReportScopeQueryDto;
					return !period || typeof to !== 'string' || daysBetween(period, to) < REPORT_CUSTOM_PERIOD_MAX_DAYS;
				},
			},
		},
		{message: REPORT_CUSTOM_PERIOD_LENGTH},
	)
	to?: string;
}

function hasPeriod({interval, period, to}: ReportScopeQueryDto): boolean {
	return interval !== undefined || period !== undefined || to !== undefined;
}

const IsReportScope = () =>
	applyDecorators(
		IsOptional(),
		// `ValidateNested` alone accepts an array, whose missing account ids would read as every account.
		IsObject(),
		ValidateNested(),
		Type(() => ReportScopeQueryDto),
	);

export class ScopableSummaryQueryDto
	extends BankTransactionSummaryQueryDto
	implements PeriodScopable<BankTransactionSummaryQuery, 'month'>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableSpendingPaceQueryDto extends HomeReadQueryDto implements Scopable<HomeReadQuery> {
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableBreakdownQueryDto
	extends BankTransactionBreakdownQueryDto
	implements PeriodScopable<BankTransactionBreakdownQuery, 'from' | 'to'>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableCashFlowQueryDto
	extends BankTransactionCashFlowQueryDto
	implements PeriodScopable<BankTransactionCashFlowQuery, 'from' | 'to'>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableBalanceTrendQueryDto
	extends BankBalanceTrendQueryDto
	implements PeriodScopable<BankBalanceTrendQuery, 'from' | 'to'>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopablePeriodSpendingQueryDto
	extends PeriodSpendingQueryDto
	implements PeriodScopable<PeriodSpendingQuery, keyof ReportPeriodQuery>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableMerchantRankingQueryDto
	extends MerchantRankingQueryDto
	implements PeriodScopable<MerchantRankingQuery, keyof ReportPeriodQuery>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableMerchantPeriodsQueryDto
	extends BankTransactionCashFlowQueryDto
	implements PeriodScopable<MerchantGroupPeriodsQuery, 'from' | 'to'>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableStandsOutQueryDto extends HomeReadQueryDto implements Scopable<HomeReadQuery> {
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableOneOffPurchasesQueryDto
	extends OneOffPurchasesQueryDto
	implements PeriodScopable<OneOffPurchasesQuery, keyof ReportPeriodQuery>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableRecurringSeriesQueryDto extends RecurringSeriesQueryDto implements Scopable<RecurringSeriesQuery> {
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableRecurringExpectedQueryDto
	extends RecurringExpectedQueryDto
	implements Scopable<RecurringExpectedQuery>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableTransactionsQueryDto extends BankTransactionQueryDto implements ScopableBankTransactionsQuery {
	@IsReportScope()
	scope?: ReportScopeQueryDto;

	@ValidateIf(({scope}: ScopableTransactionsQueryDto) => scope !== undefined)
	@IsCalendarDate()
	asOf?: string;
}
