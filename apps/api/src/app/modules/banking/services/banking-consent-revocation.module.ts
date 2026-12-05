import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {BANK_DISCONNECT_QUEUE, PENDING_PROVIDER_DELETE_QUEUE} from '@core/queue/queue.constants';

import {PendingProviderDelete} from '../pending-provider-delete.entity';
import {BankDisconnectRetryProcessor} from './bank-disconnect-retry.processor';
import {BankingConsentRevocationService} from './banking-consent-revocation.service';
import {BankingEncryptionService} from './banking-encryption.service';
import {EnableBankingClient} from './enable-banking.client';
import {PendingProviderDeleteProcessor, PendingProviderDeleteService} from './pending-provider-delete.service';

/** Leaf module so account deletion can revoke bank consents without importing BankingModule. */
@Module({
	imports: [
		TypeOrmModule.forFeature([PendingProviderDelete]),
		BullModule.registerQueue({name: BANK_DISCONNECT_QUEUE}, {name: PENDING_PROVIDER_DELETE_QUEUE}),
		OperatorAlertModule,
	],
	providers: [
		EnableBankingClient,
		BankingEncryptionService,
		BankingConsentRevocationService,
		PendingProviderDeleteService,
		PendingProviderDeleteProcessor,
		BankDisconnectRetryProcessor,
	],
	exports: [
		EnableBankingClient,
		BankingEncryptionService,
		BankingConsentRevocationService,
		PendingProviderDeleteService,
	],
})
export class BankingConsentRevocationModule {}
