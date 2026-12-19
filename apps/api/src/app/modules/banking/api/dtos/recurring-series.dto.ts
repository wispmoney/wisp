import type {
	RecurringChangesQuery,
	RecurringContinuationUpdate,
	RecurringExpectedQuery,
	RecurringSeriesHiddenUpdate,
	RecurringSeriesQuery,
} from '@wisp/contracts';
import {IsBoolean, Matches} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {YEAR_MONTH_PATTERN} from '../constants/patterns.constants';

export class RecurringSeriesQueryDto implements RecurringSeriesQuery {
	@IsCalendarDate()
	asOf: string;
}

export class RecurringChangesQueryDto implements RecurringChangesQuery {
	@Matches(YEAR_MONTH_PATTERN)
	month: string;

	@IsCalendarDate()
	asOf: string;
}

export class RecurringSeriesHiddenUpdateDto implements RecurringSeriesHiddenUpdate {
	@IsBoolean()
	hidden: boolean;
}

export class RecurringContinuationUpdateDto implements RecurringContinuationUpdate {
	@IsBoolean()
	linked: boolean;
}

export class RecurringExpectedQueryDto extends RecurringSeriesQueryDto implements RecurringExpectedQuery {
	@IsCalendarDate()
	from: string;

	@IsCalendarDate()
	to: string;
}
