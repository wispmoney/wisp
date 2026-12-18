import {ONE_OFF_PURCHASES_MAX_LIMIT, type OneOffPurchasesQuery} from '@wisp/contracts';
import {Transform} from 'class-transformer';
import {IsInt, IsOptional, Max, Min} from 'class-validator';

import {transformStrictDecimalInteger} from '@core/pagination/pagination.transform';

import {PeriodQueryDto} from './period-query.dto';

export class OneOffPurchasesQueryDto extends PeriodQueryDto implements OneOffPurchasesQuery {
	@IsOptional()
	@Transform(transformStrictDecimalInteger)
	@IsInt()
	@Min(1)
	@Max(ONE_OFF_PURCHASES_MAX_LIMIT)
	limit?: number;
}
