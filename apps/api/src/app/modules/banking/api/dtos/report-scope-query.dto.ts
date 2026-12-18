import {applyDecorators} from '@nestjs/common';
import {
	type BankBalanceTrendQuery,
	type BankTransactionBreakdownQuery,
	type BankTransactionCashFlowQuery,
	type BankTransactionSummaryQuery,
	type HomeReadQuery,
	type MerchantRankingQuery,
	type OneOffPurchasesQuery,
	type PeriodSpendingQuery,
	REPORT_COUNT_THROUGH,
	type RecurringExpectedQuery,
	type RecurringSeriesQuery,
	type ReportCountThrough,
	type ReportScopeQuery,
	type Scopable,
	type ScopableBankTransactionsQuery,
} from '@wisp/contracts';
import {Type} from 'class-transformer';
import {IsArray, IsIn, IsObject, IsOptional, IsUUID, ValidateIf, ValidateNested} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {BankTransactionBreakdownQueryDto} from './bank-transaction-breakdown-query.dto';
import {BankBalanceTrendQueryDto, BankTransactionCashFlowQueryDto} from './bank-transaction-cash-flow-query.dto';
import {BankTransactionQueryDto} from './bank-transaction-query.dto';
import {BankTransactionSummaryQueryDto} from './bank-transaction-summary-query.dto';
import {HomeReadQueryDto} from './home-read-query.dto';
import {MerchantRankingQueryDto} from './merchant-query.dto';
import {OneOffPurchasesQueryDto} from './one-off-purchases-query.dto';
import {PeriodSpendingQueryDto} from './period-spending-query.dto';
import {RecurringExpectedQueryDto, RecurringSeriesQueryDto} from './recurring-series.dto';

export class ReportScopeQueryDto implements ReportScopeQuery {
	@IsIn(REPORT_COUNT_THROUGH)
	countThrough: ReportCountThrough;

	@IsOptional()
	@IsArray()
	@IsUUID('4', {each: true})
	bankAccountIds?: string[];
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
	implements Scopable<BankTransactionSummaryQuery>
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
	implements Scopable<BankTransactionBreakdownQuery>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableCashFlowQueryDto
	extends BankTransactionCashFlowQueryDto
	implements Scopable<BankTransactionCashFlowQuery>
{
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableBalanceTrendQueryDto extends BankBalanceTrendQueryDto implements Scopable<BankBalanceTrendQuery> {
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopablePeriodSpendingQueryDto extends PeriodSpendingQueryDto implements Scopable<PeriodSpendingQuery> {
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableMerchantRankingQueryDto extends MerchantRankingQueryDto implements Scopable<MerchantRankingQuery> {
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableStandsOutQueryDto extends HomeReadQueryDto implements Scopable<HomeReadQuery> {
	@IsReportScope()
	scope?: ReportScopeQueryDto;
}

export class ScopableOneOffPurchasesQueryDto extends OneOffPurchasesQueryDto implements Scopable<OneOffPurchasesQuery> {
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
