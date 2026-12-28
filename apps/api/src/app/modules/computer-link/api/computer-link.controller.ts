import {Body, Controller, HttpCode, Post} from '@nestjs/common';
import {Throttle} from '@nestjs/throttler';
import {type ComputerLinkRequest, computerLinkRequestSchema} from '@wisp/contracts';

import {COMPUTER_LINK_WINDOW} from '@core/rate-limit/rate-limit.module';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {ComputerLinkService} from '../computer-link.service';
import {signedInAccount} from './signed-in-account';

@Controller('accounts/me/computer-link')
export class ComputerLinkController {
	constructor(private readonly computerLinkService: ComputerLinkService) {}

	@Post()
	@HttpCode(204)
	@Throttle({[COMPUTER_LINK_WINDOW]: {getTracker: signedInAccount}})
	async send(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(computerLinkRequestSchema)) {bankId}: ComputerLinkRequest,
	): Promise<void> {
		await this.computerLinkService.send(account, bankId);
	}
}
