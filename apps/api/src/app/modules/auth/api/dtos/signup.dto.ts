import type {SignUpRequest} from '@wisp/contracts';
import {Allow, IsEmail, IsNotEmpty, IsString, Length} from 'class-validator';

import {Account} from '@modules/account/account.entity';

import {NormalizeEmail} from './normalize-email';

export class SignUpDto implements SignUpRequest {
	@NormalizeEmail()
	@IsNotEmpty()
	@IsEmail()
	@Length(1, 255)
	email: Account['email'];

	@IsNotEmpty()
	@IsString()
	@Length(8, 255)
	password: Account['password'];

	/** Never refused: signup stores the default zone for a missing or unsupported value. */
	@Allow()
	timeZone?: Account['timeZone'];

	/** Never refused: a value that is not a source tag is dropped (`sourceTag`). */
	@Allow()
	ref?: string;

	@Allow()
	referrer?: string;
}
