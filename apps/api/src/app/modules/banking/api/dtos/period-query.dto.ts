import {PERIOD_INTERVALS, type PeriodInterval} from '@wisp/contracts';
import {IsIn, ValidateBy, ValidateIf} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {CUSTOM_PERIOD_RANGE} from '../constants/banking-messages.constants';

/** The period a compared report reads: one holding `period`, or the custom range `period` through `to`. */
export abstract class PeriodQueryDto {
	@IsIn(PERIOD_INTERVALS)
	interval: PeriodInterval;

	@IsCalendarDate()
	period: string;

	@ValidateIf(({interval}: PeriodQueryDto, to) => interval === 'custom' || to !== undefined)
	@ValidateBy(
		{
			name: 'customPeriodEnd',
			validator: {
				validate: (to, args) => {
					const {interval, period} = args?.object as PeriodQueryDto;
					return interval === 'custom' && typeof to === 'string' && to >= period;
				},
			},
		},
		{message: CUSTOM_PERIOD_RANGE},
	)
	@IsCalendarDate()
	to?: string;

	@IsCalendarDate()
	asOf: string;
}
