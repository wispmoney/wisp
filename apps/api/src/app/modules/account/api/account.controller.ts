import {Body, Controller, Delete, Get, HttpCode, Patch} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {
	type AccountDeleteRequest,
	type Account as AccountResponse,
	type AccountUpdateRequest,
	type AiAllowance,
	accountUpdateRequestSchema,
	passwordReauthRequestSchema,
} from '@wisp/contracts';

import {Clock} from '@core/time/clock';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {SkipEmailVerification} from '@modules/auth/decorators/skip-email-verification.decorator';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {AiLimitsService} from '@modules/banking/categorization/limits/ai-limits.service';

import {AccountDeletionService} from '../account-deletion.service';
import {Account} from '../account.entity';
import {AccountService} from '../account.service';
import {toAccountResponse} from './account-response';

@Controller('accounts')
export class AccountController {
	constructor(
		private readonly accountService: AccountService,
		private readonly accountDeletionService: AccountDeletionService,
		private readonly categorizationScheduler: CategorizationScheduler,
		private readonly aiLimitsService: AiLimitsService,
		private readonly clock: Clock,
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
		@Body(new ZodValidationPipe(accountUpdateRequestSchema))
		{
			name,
			timeZone,
			aiCategorizationEnabled,
			monthStartDay,
			setupDone,
			statementBankId,
			importReminderStep,
		}: AccountUpdateRequest,
		@CurrentAccount() account: Account,
	): Promise<AccountResponse> {
		const updates = {
			...(name !== undefined && {name}),
			...(timeZone !== undefined && {timeZone}),
			...(aiCategorizationEnabled !== undefined && {aiCategorizationEnabled}),
			...(monthStartDay !== undefined && {monthStartDay}),
			...(setupDone && !account.setupDoneAt && {setupDoneAt: this.clock.now()}),
			...(statementBankId !== undefined && {statementBankId}),
			...(importReminderStep !== undefined && {importReminderStep}),
		};
		if (Object.keys(updates).length === 0) return toAccountResponse(account);
		const saved = await this.accountService.updateSettings(account.id, updates);
		// apps/api/docs/categorization.md, "Pipeline order": the reply doesn't wait for the queue.
		if (saved.turnedOnAiCategorization) void this.categorizationScheduler.enqueueSkippedForAccount(account.id);
		return toAccountResponse(saved.account);
	}

	@Delete('me')
	@HttpCode(204)
	@Throttle({default: {limit: 3, ttl: minutes(1)}})
	async deleteMe(
		@Body(new ZodValidationPipe(passwordReauthRequestSchema)) dto: AccountDeleteRequest,
		@CurrentAccount() account: Account,
	): Promise<void> {
		await this.accountDeletionService.deleteAccount(account.id, dto.password, dto.twoFactorCode);
	}
}
