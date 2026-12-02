import type {AccountDeleteRequest} from '@wisp/contracts';
import {IsNotEmpty, IsString, Length} from 'class-validator';

import {Account} from '@modules/account/account.entity';
import {ReauthDto} from '@modules/auth/api/dtos/two-step.dto';

export class AccountDeleteDto extends ReauthDto implements AccountDeleteRequest {
	@IsNotEmpty()
	@IsString()
	@Length(8, 255)
	password: Account['password'];
}
