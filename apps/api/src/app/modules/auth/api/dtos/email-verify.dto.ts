import type {EmailVerifyRequest} from '@wisp/contracts';
import {IsEmail, IsNotEmpty, IsString, Length, Matches, MaxLength} from 'class-validator';

import {Account} from '@modules/account/account.entity';

import {NormalizeEmail} from './normalize-email';

export class EmailVerifyDto implements EmailVerifyRequest {
	@IsNotEmpty()
	@Matches(/^[0-9]{6}$/, {message: 'Verification code must be 6 digits.'})
	code: string;

	@NormalizeEmail()
	@IsNotEmpty()
	@IsEmail()
	@Length(1, 255)
	email: Account['email'];

	@IsNotEmpty()
	@IsString()
	@MaxLength(255)
	password: Account['password'];
}
