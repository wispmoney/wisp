import type {LogInRequest} from '@wisp/contracts';
import {IsEmail, IsNotEmpty, IsOptional, IsString, Length, MaxLength, MinLength} from 'class-validator';

import {Account} from '@modules/account/account.entity';

import {NormalizeEmail} from './normalize-email';

export class LogInDto implements LogInRequest {
	@NormalizeEmail()
	@IsNotEmpty()
	@IsEmail()
	@Length(1, 255)
	email: Account['email'];

	@IsNotEmpty()
	@IsString()
	@MinLength(8)
	@MaxLength(255)
	password: Account['password'];

	@IsOptional()
	@IsString()
	@Length(1, 32)
	twoFactorCode?: string;
}
