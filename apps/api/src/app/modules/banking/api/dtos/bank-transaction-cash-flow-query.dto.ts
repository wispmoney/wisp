import {
	BALANCE_TREND_INTERVALS,
	type BalanceTrendInterval,
	type BankBalanceTrendQuery,
	type BankTransactionCashFlowQuery,
	CASH_FLOW_INTERVALS,
	type CashFlowInterval,
} from '@wisp/contracts';
import {IsIn} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {IsOwnPeriodField} from './period-query.dto';

export abstract class PeriodRangeQueryDto {
	@IsOwnPeriodField()
	@IsCalendarDate()
	from: string;

	@IsOwnPeriodField()
	@IsCalendarDate()
	to: string;

	@IsCalendarDate()
	asOf: string;
}

export class BankTransactionCashFlowQueryDto extends PeriodRangeQueryDto implements BankTransactionCashFlowQuery {
	@IsIn(CASH_FLOW_INTERVALS)
	interval: CashFlowInterval;
}

export class BankBalanceTrendQueryDto extends PeriodRangeQueryDto implements BankBalanceTrendQuery {
	@IsIn(BALANCE_TREND_INTERVALS)
	interval: BalanceTrendInterval;
}
