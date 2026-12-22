import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';

import {EnableBankingClient} from '../sync/enable-banking.client';
import {BankingConsentRevocationService} from './banking-consent-revocation.service';
import {BankingEncryptionService} from './banking-encryption.service';
import {PENDING_PROVIDER_DELETE_QUEUE} from './pending-provider-delete-queue.constants';
import {PendingProviderDelete} from './pending-provider-delete.entity';
import {PendingProviderDeleteProcessor, PendingProviderDeleteService} from './pending-provider-delete.service';

@Module({
	imports: [
		TypeOrmModule.forFeature([PendingProviderDelete]),
		BullModule.registerQueue({name: PENDING_PROVIDER_DELETE_QUEUE}),
		OperatorAlertModule,
	],
	providers: [
		EnableBankingClient,
		BankingEncryptionService,
		BankingConsentRevocationService,
		PendingProviderDeleteService,
		PendingProviderDeleteProcessor,
	],
	exports: [
		EnableBankingClient,
		BankingEncryptionService,
		BankingConsentRevocationService,
		PendingProviderDeleteService,
	],
})
export class BankingConsentRevocationModule {}
