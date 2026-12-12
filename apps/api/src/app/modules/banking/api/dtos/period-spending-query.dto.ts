import {BREAKDOWN_INTERVALS, type BreakdownInterval, type PeriodSpendingQuery} from '@wisp/contracts';
import {IsIn} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

export class PeriodSpendingQueryDto implements PeriodSpendingQuery {
	@IsIn(BREAKDOWN_INTERVALS)
	interval: BreakdownInterval;

	@IsCalendarDate()
	period: string;

	@IsCalendarDate()
	asOf: string;
}
