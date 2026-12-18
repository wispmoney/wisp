import type {
	PasswordReauthRequest,
	ReauthRequest,
	TwoFactorDisableRequest,
	TwoFactorEnableRequest,
	TwoFactorSetupRequest,
} from '@wisp/contracts';
import {IsNotEmpty, IsOptional, IsString, Length, Matches} from 'class-validator';

import {Account} from '@modules/account/account.entity';

export class ReauthDto implements ReauthRequest {
	@IsOptional()
	@IsString()
	@Length(1, 32)
	twoFactorCode?: string;
}

export class TwoFactorEnableDto implements TwoFactorEnableRequest {
	@IsString()
	@Matches(/^\s*\d{6}\s*$/, {message: 'code must be six digits'})
	code: string;
}

export class PasswordReauthDto extends ReauthDto implements PasswordReauthRequest {
	@IsNotEmpty()
	@IsString()
	@Length(8, 255)
	password: Account['password'];
}

export class TwoFactorDisableDto extends PasswordReauthDto implements TwoFactorDisableRequest {}

export class TwoFactorSetupDto implements TwoFactorSetupRequest {
	@IsNotEmpty()
	@IsString()
	@Length(8, 255)
	password: Account['password'];
}
