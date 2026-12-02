import {Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import type {ImportReminder, ImportReminderList} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {Public} from '@modules/auth/decorators/public.decorator';

import {ImportReminderService} from '../import-reminder.service';
import {ImportReminderUnsubscribeDto, ImportReminderUpdateDto} from './import-reminder.dto';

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
		@Param('bankAccountId', ParseUUIDPipe) bankAccountId: string,
		@Body() dto: ImportReminderUpdateDto,
	): Promise<ImportReminder> {
		return this.importReminderService.update(account.id, bankAccountId, dto.day);
	}

	/** The link in a reminder email: its code alone turns that reminder off, without logging in. */
	@Public()
	@Post('unsubscribe')
	@HttpCode(204)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async unsubscribe(@Body() dto: ImportReminderUnsubscribeDto): Promise<void> {
		await this.importReminderService.unsubscribe(dto.token);
	}
}
