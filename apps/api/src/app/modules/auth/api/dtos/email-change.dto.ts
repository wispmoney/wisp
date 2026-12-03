import type {EmailChangeRequest} from '@wisp/contracts';
import {IsEmail, IsNotEmpty, IsString, Length} from 'class-validator';

import {Account} from '@modules/account/account.entity';

import {NormalizeEmail} from './normalize-email';
import {ReauthDto} from './two-factor.dto';

export class EmailChangeRequestDto extends ReauthDto implements EmailChangeRequest {
	@NormalizeEmail()
	@IsNotEmpty()
	@IsEmail()
	@Length(1, 255)
	newEmail: Account['email'];

	@IsNotEmpty()
	@IsString()
	@Length(8, 255)
	currentPassword: Account['password'];
}
