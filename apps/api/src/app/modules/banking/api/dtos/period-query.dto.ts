import {applyDecorators} from '@nestjs/common';
import {PERIOD_INTERVALS, type PeriodInterval, type ReportPeriodQuery, type ReportScopeQuery} from '@wisp/contracts';
import {IsIn, ValidateBy, ValidateIf} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {CUSTOM_PERIOD_RANGE, PERIOD_IN_SCOPE} from '../constants/banking-messages.constants';

export function scopeHasPeriod(query: object): boolean {
	const {scope} = query as {scope?: Partial<ReportScopeQuery>};
	return typeof scope === 'object' && scope !== null && scope.interval !== undefined;
}

export const IsOwnPeriodField = () =>
	applyDecorators(
		ValidateIf((query: object, value) => value !== undefined || !scopeHasPeriod(query)),
		ValidateBy(
			{name: 'notBesideScopePeriod', validator: {validate: (_value, args) => !scopeHasPeriod(args!.object)}},
			{message: PERIOD_IN_SCOPE},
		),
	);

export const IsCustomPeriodEnd = () =>
	applyDecorators(
		ValidateIf(({interval}: Partial<ReportPeriodQuery>, to) => interval === 'custom' || to !== undefined),
		ValidateBy(
			{
				name: 'customPeriodEnd',
				validator: {
					validate: (to, args) => {
						const {interval, period} = args?.object as Partial<ReportPeriodQuery>;
						return interval === 'custom' && typeof to === 'string' && !!period && to >= period;
					},
				},
			},
			{message: CUSTOM_PERIOD_RANGE},
		),
		IsCalendarDate(),
	);

export abstract class PeriodQueryDto implements ReportPeriodQuery {
	@IsOwnPeriodField()
	@IsIn(PERIOD_INTERVALS)
	interval: PeriodInterval;

	@IsOwnPeriodField()
	@IsCalendarDate()
	period: string;

	@IsOwnPeriodField()
	@IsCustomPeriodEnd()
	to?: string;

	@IsCalendarDate()
	asOf: string;
}
