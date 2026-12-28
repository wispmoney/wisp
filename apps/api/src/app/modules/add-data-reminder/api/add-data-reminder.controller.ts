import {Controller, Delete, Put} from '@nestjs/common';
import type {Account as AccountResponse} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';
import {toAccountResponse} from '@modules/account/api/account-response';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {AddDataReminderService} from '../add-data-reminder.service';

@Controller('accounts/me/add-data-reminder')
export class AddDataReminderController {
	constructor(private readonly addDataReminderService: AddDataReminderService) {}

	@Put()
	async ask(@CurrentAccount() account: Account): Promise<AccountResponse> {
		return toAccountResponse(await this.addDataReminderService.ask(account.id));
	}

	@Delete()
	async takeBack(@CurrentAccount() account: Account): Promise<AccountResponse> {
		return toAccountResponse(await this.addDataReminderService.takeBack(account.id));
	}
}
