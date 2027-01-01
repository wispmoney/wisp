import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {APP_INTERCEPTOR} from '@nestjs/core';
import {TypeOrmModule} from '@nestjs/typeorm';

import {EmailModule} from '@core/email/email.module';
import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {RedisModule} from '@core/redis/redis.module';
import {SessionModule} from '@core/session/session.module';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransactionCategorizationModule} from '@modules/banking/categorization/bank-transaction-categorization.module';
import {BankingAuthorizationStateModule} from '@modules/banking/connections/banking-authorization-state.module';
import {BankingConsentRevocationModule} from '@modules/banking/connections/banking-consent-revocation.module';

import {ACCOUNT_CLEANUP_QUEUE} from './account-cleanup-queue.constants';
import {AccountCleanupProcessor} from './account-cleanup.processor';
import {AccountDeletionService} from './account-deletion.service';
import {AccountJobsService} from './account-jobs.service';
import {AccountTally} from './account-tally.entity';
import {AccountVisitInterceptor} from './account-visit.interceptor';
import {Account} from './account.entity';
import {AccountService} from './account.service';
import {AccountController} from './api/account.controller';
import {InactiveAccountService} from './inactive-account.service';
import {SecurityEmailService} from './security-email.service';
import {TwoFactorService} from './two-factor.service';
import {UnconfirmedAccountCleanupService} from './unconfirmed-account-cleanup.service';
import {UnusedDemoCleanupService} from './unused-demo-cleanup.service';

@Module({
	imports: [
		TypeOrmModule.forFeature([Account, AccountTally, BankConnection]),
		BullModule.registerQueue({name: ACCOUNT_CLEANUP_QUEUE}),
		EmailModule,
		OperatorAlertModule,
		RedisModule,
		SessionModule,
		BankingAuthorizationStateModule,
		BankingConsentRevocationModule,
		BankTransactionCategorizationModule,
	],
	providers: [
		AccountService,
		AccountDeletionService,
		AccountJobsService,
		SecurityEmailService,
		TwoFactorService,
		UnconfirmedAccountCleanupService,
		InactiveAccountService,
		UnusedDemoCleanupService,
		AccountCleanupProcessor,
		{provide: APP_INTERCEPTOR, useClass: AccountVisitInterceptor},
	],
	controllers: [AccountController],
	exports: [AccountService, AccountDeletionService, SecurityEmailService, TwoFactorService],
})
export class AccountModule {}
