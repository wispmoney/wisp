import {applyDecorators} from '@nestjs/common';
import {
	type BankTransactionBreakdownQuery,
	type BankTransactionSummaryQuery,
	type HomeReadQuery,
	REPORT_COUNT_THROUGH,
	type ReportCountThrough,
	type ReportScopeQuery,
	type Scopable,
	type ScopableBankTransactionsQuery,
} from '@wisp/contracts';
import {Type} from 'class-transformer';
import {IsArray, IsIn, IsObject, IsOptional, IsUUID, ValidateIf, ValidateNested} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {BankTransactionBreakdownQueryDto} from './bank-transaction-breakdown-query.dto';
import {BankTransactionQueryDto} from './bank-transaction-query.dto';
import {BankTransactionSummaryQueryDto} from './bank-transaction-summary-query.dto';
import {HomeReadQueryDto} from './home-read-query.dto';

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

export class ScopableTransactionsQueryDto extends BankTransactionQueryDto implements ScopableBankTransactionsQuery {
	@IsReportScope()
	scope?: ReportScopeQueryDto;

	@ValidateIf(({scope}: ScopableTransactionsQueryDto) => scope !== undefined)
	@IsCalendarDate()
	asOf?: string;
}
