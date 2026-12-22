import {Body, Controller, Delete, Get, HttpCode, Patch, Put, Req} from '@nestjs/common';
import {
	type NotificationPreferencesUpdate,
	type NotificationSettings,
	type PushSubscriptionRegistration,
	type PushSubscriptionRemoval,
	notificationPreferencesUpdateSchema,
	pushSubscriptionRegistrationSchema,
	pushSubscriptionRemovalSchema,
} from '@wisp/contracts';
import {Request} from 'express';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {PushNotificationService} from '../push-notification.service';

@Controller('notifications')
export class NotificationController {
	constructor(private readonly pushNotificationService: PushNotificationService) {}

	@Get()
	getSettings(@CurrentAccount() account: Account): Promise<NotificationSettings> {
		return this.pushNotificationService.getSettings(account.id);
	}

	@Patch('preferences')
	updatePreferences(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(notificationPreferencesUpdateSchema)) dto: NotificationPreferencesUpdate,
	): Promise<NotificationSettings> {
		return this.pushNotificationService.updatePreferences(account.id, dto);
	}

	@Put('subscriptions')
	@HttpCode(204)
	async register(
		@CurrentAccount() account: Account,
		@Req() request: Request,
		@Body(new ZodValidationPipe(pushSubscriptionRegistrationSchema)) dto: PushSubscriptionRegistration,
	): Promise<void> {
		await this.pushNotificationService.register(account.id, request.session.id, dto);
	}

	@Delete('subscriptions')
	@HttpCode(204)
	async remove(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(pushSubscriptionRemovalSchema)) dto: PushSubscriptionRemoval,
	): Promise<void> {
		await this.pushNotificationService.remove(account.id, dto.endpoint);
	}
}
