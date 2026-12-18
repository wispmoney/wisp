import {
	PERSONAL_ACCESS_TOKEN_LIFETIMES,
	type PersonalAccessTokenCreateRequest,
	type PersonalAccessTokenLifetime,
} from '@wisp/contracts';
import {Transform} from 'class-transformer';
import {IsIn, IsNotEmpty, IsString, Length, ValidateIf} from 'class-validator';

import {ReauthDto} from './two-factor.dto';

export class PersonalAccessTokenCreateDto extends ReauthDto implements PersonalAccessTokenCreateRequest {
	@IsNotEmpty()
	@IsString()
	@Length(8, 255)
	password: string;

	@Transform(({value}: {value: unknown}) => (typeof value === 'string' ? value.trim() : value))
	@IsString()
	@Length(1, 100)
	name: string;

	@ValidateIf((_dto, value) => value !== null)
	@IsIn(PERSONAL_ACCESS_TOKEN_LIFETIMES)
	expiresInDays: PersonalAccessTokenLifetime | null = 90;
}
