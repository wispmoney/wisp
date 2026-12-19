import type {BankTransactionSummaryQuery} from '@wisp/contracts';
import {Matches} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {YEAR_MONTH_PATTERN} from '../constants/patterns.constants';
import {IsOwnPeriodField} from './period-query.dto';

export class BankTransactionSummaryQueryDto implements BankTransactionSummaryQuery {
	@IsOwnPeriodField()
	@Matches(YEAR_MONTH_PATTERN)
	month: string;

	@IsCalendarDate()
	asOf: string;
}
