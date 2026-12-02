import {
	type NotCountedRequest,
	type OperatorControlSettingsUpdate,
	SIGN_UP_DAILY_LIMIT_MAX,
	SUPPORT_BANNER_MAX_LENGTH,
} from '@wisp/contracts';
import {Transform} from 'class-transformer';
import {IsBoolean, IsEmail, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min} from 'class-validator';

import {NormalizeEmail} from '@modules/auth/api/dtos/normalize-email';

export class OperatorSettingsUpdateDto implements OperatorControlSettingsUpdate {
	@Transform(({value}: {value: unknown}) => (typeof value === 'string' ? value.trim() : value))
	@IsOptional()
	@IsString()
	@MaxLength(SUPPORT_BANNER_MAX_LENGTH)
	supportBanner?: string;

	@IsOptional()
	@IsInt()
	@Min(0)
	@Max(SIGN_UP_DAILY_LIMIT_MAX)
	signUpDailyLimit?: number;
}

export class NotCountedDto implements NotCountedRequest {
	@NormalizeEmail()
	@IsEmail()
	@Length(1, 255)
	email: string;

	@IsBoolean()
	notCounted: boolean;
}
