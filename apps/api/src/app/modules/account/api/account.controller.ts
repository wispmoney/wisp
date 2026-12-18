import {Body, Controller, Delete, Get, HttpCode, Patch} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import type {Account as AccountResponse, AiAllowance, MessageResponse} from '@wisp/contracts';

import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {SkipEmailVerification} from '@modules/auth/decorators/skip-email-verification.decorator';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {AiLimitsService} from '@modules/banking/categorization/limits/ai-limits.service';

import {AccountDeletionService} from '../account-deletion.service';
import {Account} from '../account.entity';
import {AccountService} from '../account.service';
import {AccountDeleteDto} from './account-delete.dto';
import {toAccountResponse} from './account-response';
import {AccountUpdateDto} from './account-update.dto';

@Controller('accounts')
export class AccountController {
	constructor(
		private readonly accountService: AccountService,
		private readonly accountDeletionService: AccountDeletionService,
		private readonly categorizationScheduler: CategorizationScheduler,
		private readonly aiLimitsService: AiLimitsService,
	) {}

	@Get('me')
	@SkipEmailVerification()
	findOne(@CurrentAccount() account: Account): AccountResponse {
		return toAccountResponse(account);
	}

	@Get('me/ai-allowance')
	getAiAllowance(@CurrentAccount() account: Account): Promise<AiAllowance> {
		return this.aiLimitsService.allowanceOf(account.id);
	}

	@Patch('me')
	async update(
		@Body() {name, timeZone, aiCategorizationEnabled, monthStartDay}: AccountUpdateDto,
		@CurrentAccount() account: Account,
	): Promise<AccountResponse> {
		const updates = {
			...(name !== undefined && {name}),
			...(timeZone !== undefined && {timeZone}),
			...(aiCategorizationEnabled !== undefined && {aiCategorizationEnabled}),
			...(monthStartDay !== undefined && {monthStartDay}),
		};
		if (Object.keys(updates).length === 0) return toAccountResponse(account);
		const saved = await this.accountService.updateSettings(account.id, updates);
		// The response doesn't wait for the queue: a late one could overwrite a newer save in the client's cache.
		if (saved.turnedOnAiCategorization) void this.categorizationScheduler.enqueueSkippedForAccount(account.id);
		return toAccountResponse(saved.account);
	}

	@Delete('me')
	@HttpCode(200)
	@Throttle({default: {limit: 3, ttl: minutes(1)}})
	deleteMe(@Body() dto: AccountDeleteDto, @CurrentAccount() account: Account): Promise<MessageResponse> {
		return this.accountDeletionService.deleteAccount(account.id, dto.password, dto.twoFactorCode);
	}
}
