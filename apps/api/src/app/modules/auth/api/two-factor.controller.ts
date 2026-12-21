import {Body, Controller, HttpCode, Post, Req} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {
	type MessageResponse,
	type TwoFactorDisableRequest,
	type TwoFactorEnableRequest,
	type TwoFactorEnabled,
	type TwoFactorSetup,
	type TwoFactorSetupRequest,
	passwordReauthRequestSchema,
	twoFactorEnableRequestSchema,
	twoFactorSetupRequestSchema,
} from '@wisp/contracts';
import {Request} from 'express';

import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {TwoFactorService} from '@modules/account/two-factor.service';

import {CurrentAccount} from '../decorators/current-user.decorator';
import {TWO_FACTOR_DISABLED} from './constants/api-messages.constants';

@Controller('auth/two-factor')
export class TwoFactorController {
	constructor(private readonly twoFactorService: TwoFactorService) {}

	@Post('setup')
	@HttpCode(201)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	setUp(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(twoFactorSetupRequestSchema)) dto: TwoFactorSetupRequest,
	): Promise<TwoFactorSetup> {
		return this.twoFactorService.startSetup(account, dto.password);
	}

	@Post('enable')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async enable(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(twoFactorEnableRequestSchema)) dto: TwoFactorEnableRequest,
		@Req() request: Request,
	): Promise<TwoFactorEnabled> {
		const enabled = await this.twoFactorService.enable(account, dto.code);
		(request.session as AuthenticatedSession).twoFactorPassed = true;
		return enabled;
	}

	@Post('disable')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async disable(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(passwordReauthRequestSchema)) dto: TwoFactorDisableRequest,
	): Promise<MessageResponse> {
		await this.twoFactorService.disable(account, dto.password, dto.twoFactorCode);
		return {message: TWO_FACTOR_DISABLED};
	}
}
