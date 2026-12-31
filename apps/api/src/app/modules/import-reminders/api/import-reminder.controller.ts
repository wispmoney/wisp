import {Body, Controller, Get, HttpCode, Param, Post, Put} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {
	type ImportReminder,
	type ImportReminderList,
	type ImportReminderUnsubscribe,
	type ImportReminderUpdate,
	importReminderUnsubscribeSchema,
	importReminderUpdateSchema,
} from '@wisp/contracts';

import {UuidPipe} from '@core/validation/uuid.pipe';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {MailProviderPost} from '@modules/auth/decorators/mail-provider-post.decorator';
import {Public} from '@modules/auth/decorators/public.decorator';

import {ImportReminderService} from '../import-reminder.service';

@Controller('import-reminders')
export class ImportReminderController {
	constructor(private readonly importReminderService: ImportReminderService) {}

	@Get()
	async list(@CurrentAccount() account: Account): Promise<ImportReminderList> {
		return {reminders: await this.importReminderService.list(account.id)};
	}

	@Put(':bankAccountId')
	update(
		@CurrentAccount() account: Account,
		@Param('bankAccountId', new UuidPipe()) bankAccountId: string,
		@Body(new ZodValidationPipe(importReminderUpdateSchema)) dto: ImportReminderUpdate,
	): Promise<ImportReminder> {
		return this.importReminderService.update(account.id, bankAccountId, dto.day);
	}

	@Public()
	@Post('unsubscribe')
	@HttpCode(204)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async unsubscribe(
		@Body(new ZodValidationPipe(importReminderUnsubscribeSchema)) dto: ImportReminderUnsubscribe,
	): Promise<void> {
		await this.importReminderService.unsubscribe(dto.token);
	}

	@Public()
	@MailProviderPost()
	@Post('one-click-unsubscribe/:token')
	@HttpCode(204)
	@Throttle({default: {limit: 300, ttl: minutes(1)}})
	async unsubscribeFromMailApp(
		@Param(new ZodValidationPipe(importReminderUnsubscribeSchema)) {token}: ImportReminderUnsubscribe,
	): Promise<void> {
		await this.importReminderService.unsubscribe(token);
	}
}
