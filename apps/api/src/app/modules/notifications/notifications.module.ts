import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {SessionModule} from '@core/session/session.module';

import {NotificationController} from './api/notification.controller';
import {PUSH_NOTIFICATION_QUEUE} from './push-notification-queue.constants';
import {PushNotificationService} from './push-notification.service';
import {PushPreferences} from './push-preferences.entity';
import {PushSubscription} from './push-subscription.entity';
import {WebPushSender} from './web-push.sender';

@Module({
	imports: [
		TypeOrmModule.forFeature([PushSubscription, PushPreferences]),
		BullModule.registerQueue({name: PUSH_NOTIFICATION_QUEUE}),
		SessionModule,
	],
	providers: [PushNotificationService, WebPushSender],
	controllers: [NotificationController],
	exports: [PushNotificationService],
})
export class NotificationsModule {}
