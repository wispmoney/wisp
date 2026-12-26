import {Entity, Unique} from 'typeorm';

import {RecurringSeriesDecision} from './recurring-series-decision.entity';

@Entity('recurring_series_hides')
@Unique('uq_recurring_series_hides_account_series', ['accountId', 'seriesKey'])
export class RecurringSeriesHide extends RecurringSeriesDecision {}
