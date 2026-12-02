import {Body, Controller, HttpCode, Post} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import type {MessageResponse, TwoStepEnabled, TwoStepSetup} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';
import {TwoStepService} from '@modules/account/two-step.service';

import {CurrentAccount} from '../decorators/current-user.decorator';
import {TWO_STEP_DISABLED} from './constants/api-messages.constants';
import {TwoStepDisableDto, TwoStepEnableDto, TwoStepSetupDto} from './dtos/two-step.dto';

@Controller('auth/two-step')
export class TwoStepController {
	constructor(private readonly twoStepService: TwoStepService) {}

	@Post('setup')
	@HttpCode(201)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	setUp(@CurrentAccount() account: Account, @Body() dto: TwoStepSetupDto): Promise<TwoStepSetup> {
		return this.twoStepService.startSetup(account, dto.password);
	}

	@Post('enable')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	enable(@CurrentAccount() account: Account, @Body() dto: TwoStepEnableDto): Promise<TwoStepEnabled> {
		return this.twoStepService.enable(account, dto.code);
	}

	@Post('disable')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async disable(@CurrentAccount() account: Account, @Body() dto: TwoStepDisableDto): Promise<MessageResponse> {
		await this.twoStepService.disable(account, dto.password, dto.twoStepCode);
		return {message: TWO_STEP_DISABLED};
	}
}
