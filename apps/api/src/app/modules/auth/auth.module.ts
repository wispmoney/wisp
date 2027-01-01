import {Module} from '@nestjs/common';
import {APP_GUARD} from '@nestjs/core';
import {TypeOrmModule} from '@nestjs/typeorm';

import {EmailModule} from '@core/email/email.module';
import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {OperatorSettingsModule} from '@core/operator-settings/operator-settings.module';
import {PersonalAccessTokenModule} from '@core/personal-access-token/personal-access-token.module';
import {RateLimitModule} from '@core/rate-limit/rate-limit.module';
import {RedisModule} from '@core/redis/redis.module';
import {SessionModule} from '@core/session/session.module';
import {AccountModule} from '@modules/account/account.module';
import {NotificationsModule} from '@modules/notifications/notifications.module';

import {AuthController} from './api/auth.controller';
import {PersonalAccessTokenController} from './api/personal-access-token.controller';
import {TwoFactorController} from './api/two-factor.controller';
import {AuthGuard} from './guards/auth.guard';
import {AfterAnswerService} from './services/after-answer.service';
import {AuthService} from './services/auth.service';
import {EmailLimitsService} from './services/email-limits.service';
import {EmailVerifierService} from './services/email-verifier.service';
import {LogInCheckService} from './services/log-in-check.service';
import {LogInTriesService} from './services/log-in-tries.service';
import {PasswordResetService} from './services/password-reset.service';
import {SessionSerializer} from './services/session.serializer';
import {SignUpDay} from './sign-up/sign-up-day.entity';
import {SignUpLimitsService} from './sign-up/sign-up-limits.service';

@Module({
	imports: [
		RedisModule,
		RateLimitModule,
		AccountModule,
		EmailModule,
		SessionModule,
		PersonalAccessTokenModule,
		NotificationsModule,
		OperatorAlertModule,
		OperatorSettingsModule,
		TypeOrmModule.forFeature([SignUpDay]),
	],
	providers: [
		AuthService,
		EmailVerifierService,
		PasswordResetService,
		SessionSerializer,
		LogInCheckService,
		SignUpLimitsService,
		LogInTriesService,
		AfterAnswerService,
		EmailLimitsService,
		{provide: APP_GUARD, useClass: AuthGuard},
	],
	controllers: [AuthController, PersonalAccessTokenController, TwoFactorController],
	exports: [AuthService, AfterAnswerService],
})
export class AuthModule {}
