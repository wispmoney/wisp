import {Module} from '@nestjs/common';
import {APP_GUARD} from '@nestjs/core';
import {PassportModule} from '@nestjs/passport';
import {TypeOrmModule} from '@nestjs/typeorm';

import {EmailModule} from '@core/email/email.module';
import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {OperatorSettingsModule} from '@core/operator-settings/operator-settings.module';
import {PersonalAccessTokenModule} from '@core/personal-access-token/personal-access-token.module';
import {SlidingWindowLimiter} from '@core/rate-limit/sliding-window-limiter';
import {RedisModule} from '@core/redis/redis.module';
import {SessionModule} from '@core/session/session.module';
import {AccountModule} from '@modules/account/account.module';
import {NotificationsModule} from '@modules/notifications/notifications.module';

import {AuthController} from './api/auth.controller';
import {PersonalAccessTokenController} from './api/personal-access-token.controller';
import {TwoFactorController} from './api/two-factor.controller';
import {AuthGuard} from './guards/auth.guard';
import {AuthService} from './services/auth.service';
import {EmailVerifierService} from './services/email-verifier.service';
import {LogInTriesService} from './services/log-in-tries.service';
import {PasswordResetService} from './services/password-reset.service';
import {SessionSerializer} from './services/session.serializer';
import {SignUpDay} from './sign-up/sign-up-day.entity';
import {SignUpLimitsService} from './sign-up/sign-up-limits.service';
import {LocalStrategy} from './strategies/local.strategy';

@Module({
	imports: [
		RedisModule,
		AccountModule,
		EmailModule,
		SessionModule,
		PersonalAccessTokenModule,
		NotificationsModule,
		OperatorAlertModule,
		OperatorSettingsModule,
		TypeOrmModule.forFeature([SignUpDay]),
		PassportModule.register({session: true}),
	],
	providers: [
		AuthService,
		EmailVerifierService,
		PasswordResetService,
		SessionSerializer,
		LocalStrategy,
		SignUpLimitsService,
		LogInTriesService,
		SlidingWindowLimiter,
		{provide: APP_GUARD, useClass: AuthGuard},
	],
	controllers: [AuthController, PersonalAccessTokenController, TwoFactorController],
})
export class AuthModule {}
