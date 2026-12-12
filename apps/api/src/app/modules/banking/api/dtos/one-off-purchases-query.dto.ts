import {
	BREAKDOWN_INTERVALS,
	type BreakdownInterval,
	ONE_OFF_PURCHASES_MAX_LIMIT,
	type OneOffPurchasesQuery,
} from '@wisp/contracts';
import {Transform} from 'class-transformer';
import {IsIn, IsInt, IsOptional, Max, Min} from 'class-validator';

import {transformStrictDecimalInteger} from '@core/pagination/pagination.transform';
import {IsCalendarDate} from '@core/validation/is-calendar-date';

export class OneOffPurchasesQueryDto implements OneOffPurchasesQuery {
	@IsIn(BREAKDOWN_INTERVALS)
	interval: BreakdownInterval;

	@IsCalendarDate()
	period: string;

	@IsCalendarDate()
	asOf: string;

	@IsOptional()
	@Transform(transformStrictDecimalInteger)
	@IsInt()
	@Min(1)
	@Max(ONE_OFF_PURCHASES_MAX_LIMIT)
	limit?: number;
}
