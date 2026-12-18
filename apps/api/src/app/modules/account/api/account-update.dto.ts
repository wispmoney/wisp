import {
	ACCOUNT_NAME_MAX_LENGTH,
	type AccountUpdateRequest,
	MONTH_START_DAY_MAX,
	MONTH_START_DAY_MIN,
} from '@wisp/contracts';
import {IsBoolean, IsInt, IsString, Length, Max, Min, ValidateIf} from 'class-validator';

import {Account} from '../account.entity';
import {IsSupportedTimeZone} from './time-zone.validation';

/** Each field is optional; a field that is sent (even as null) must be valid. */
export class AccountUpdateDto implements AccountUpdateRequest {
	@ValidateIf((_dto, value) => value !== undefined)
	@IsString()
	@Length(1, ACCOUNT_NAME_MAX_LENGTH)
	name?: Account['name'];

	@ValidateIf((_dto, value) => value !== undefined)
	@IsSupportedTimeZone()
	timeZone?: Account['timeZone'];

	@ValidateIf((_dto, value) => value !== undefined)
	@IsBoolean()
	aiCategorizationEnabled?: Account['aiCategorizationEnabled'];

	@ValidateIf((_dto, value) => value !== undefined)
	@IsInt()
	@Min(MONTH_START_DAY_MIN)
	@Max(MONTH_START_DAY_MAX)
	monthStartDay?: Account['monthStartDay'];
}
