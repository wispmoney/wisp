import {ClassSerializerInterceptor, Module} from '@nestjs/common';
import {APP_FILTER, APP_GUARD, APP_INTERCEPTOR} from '@nestjs/core';

import {ConfigurationModule} from '@core/config/config.module';
import {DatabaseModule} from '@core/database/database.module';
import {EmailModule} from '@core/email/email.module';
import {ErrorTrackingModule} from '@core/error-tracking/error-tracking.module';
import {HealthModule} from '@core/health/health.module';
import {QueueModule} from '@core/queue/queue.module';
import {RateLimitModule} from '@core/rate-limit/rate-limit.module';
import {RequestLimitGuard} from '@core/rate-limit/request-limit.guard';
import {RedisModule} from '@core/redis/redis.module';
import {SessionModule} from '@core/session/session.module';
import {TimeModule} from '@core/time/time.module';
import {AccountModule} from '@modules/account/account.module';
import {AddDataReminderModule} from '@modules/add-data-reminder/add-data-reminder.module';
import {AuthModule} from '@modules/auth/auth.module';
import {McpExceptionFilter} from '@modules/banking/api/mcp-exception.filter';
import {BankingModule} from '@modules/banking/banking.module';
import {ClosedTasksModule} from '@modules/closed-tasks/closed-tasks.module';
import {ComputerLinkModule} from '@modules/computer-link/computer-link.module';
import {DataExportModule} from '@modules/data-export/data-export.module';
import {DemoModule} from '@modules/demo/demo.module';
import {ExampleAccountModule} from '@modules/example-account/example-account.module';
import {ExampleAnswersModule} from '@modules/example-answers/example-answers.module';
import {FileImportModule} from '@modules/file-import/file-import.module';
import {ImportRemindersModule} from '@modules/import-reminders/import-reminders.module';
import {NotificationsModule} from '@modules/notifications/notifications.module';
import {OperatorModule} from '@modules/operator/operator.module';
import {testDataModuleWhenTesting} from '@modules/test-data/test-data-switch';
import {WebVitalsModule} from '@modules/web-vitals/web-vitals.module';

@Module({
	imports: [
		ConfigurationModule,
		ErrorTrackingModule,
		TimeModule,
		DatabaseModule,
		RedisModule,
		QueueModule,
		SessionModule,
		RateLimitModule,
		EmailModule,
		HealthModule,
		AuthModule,
		AccountModule,
		BankingModule,
		FileImportModule,
		ImportRemindersModule,
		AddDataReminderModule,
		ClosedTasksModule,
		ComputerLinkModule,
		DataExportModule,
		DemoModule,
		ExampleAccountModule,
		ExampleAnswersModule,
		NotificationsModule,
		OperatorModule,
		WebVitalsModule,
		testDataModuleWhenTesting(),
	],
	providers: [
		{provide: APP_FILTER, useClass: McpExceptionFilter},
		{provide: APP_GUARD, useClass: RequestLimitGuard},
		{provide: APP_INTERCEPTOR, useClass: ClassSerializerInterceptor},
	],
})
export class AppModule {}
