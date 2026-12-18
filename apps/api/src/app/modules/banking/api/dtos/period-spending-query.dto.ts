import type {PeriodSpendingQuery} from '@wisp/contracts';

import {PeriodQueryDto} from './period-query.dto';

export class PeriodSpendingQueryDto extends PeriodQueryDto implements PeriodSpendingQuery {}
