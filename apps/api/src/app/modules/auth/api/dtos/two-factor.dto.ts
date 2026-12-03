import type {
	PasswordReauthRequest,
	ReauthRequest,
	TwoFactorDisableRequest,
	TwoFactorEnableRequest,
	TwoFactorSetupRequest,
} from '@wisp/contracts';
import {IsNotEmpty, IsOptional, IsString, Length, Matches} from 'class-validator';

import {Account} from '@modules/account/account.entity';

/** The second step a risky action asks for with the password: the app's six digits or a backup code, as typed. */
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

/** The password asked again before a risky action, with the two-factor code when it is on. */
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
