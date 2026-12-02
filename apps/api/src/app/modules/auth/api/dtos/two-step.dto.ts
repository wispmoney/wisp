import type {ReauthRequest, TwoStepDisableRequest, TwoStepEnableRequest, TwoStepSetupRequest} from '@wisp/contracts';
import {IsNotEmpty, IsOptional, IsString, Length, Matches} from 'class-validator';

import {Account} from '@modules/account/account.entity';

/** The second step a risky action asks for with the password: the app's six digits or a backup code, as typed. */
export class ReauthDto implements ReauthRequest {
	@IsOptional()
	@IsString()
	@Length(1, 32)
	twoStepCode?: string;
}

export class TwoStepEnableDto implements TwoStepEnableRequest {
	@IsString()
	@Matches(/^\s*\d{6}\s*$/, {message: 'code must be six digits'})
	code: string;
}

export class TwoStepDisableDto extends ReauthDto implements TwoStepDisableRequest {
	@IsNotEmpty()
	@IsString()
	@Length(8, 255)
	password: Account['password'];
}

export class TwoStepSetupDto implements TwoStepSetupRequest {
	@IsNotEmpty()
	@IsString()
	@Length(8, 255)
	password: Account['password'];
}
