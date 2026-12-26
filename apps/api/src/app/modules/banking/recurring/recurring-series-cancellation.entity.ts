import type {RecurringAmountKind, RecurringCadence} from '@wisp/contracts';
import {Column, Entity, Index} from 'typeorm';

import {RecurringSeriesDecision} from './recurring-series-decision.entity';

@Entity('recurring_series_cancellations')
@Index('idx_recurring_series_cancellations_account', ['accountId'])
export class RecurringSeriesCancellation extends RecurringSeriesDecision {
	@Column({type: 'date', nullable: true})
	cancelledOn: string | null;

	@Column({type: 'varchar', length: 16})
	cadence: RecurringCadence;

	@Column({type: 'varchar', length: 16})
	amountKind: RecurringAmountKind;
}
