import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';

import {OperatorAlertModule} from '@core/operator-alert/operator-alert.module';
import {BANK_DISCONNECT_QUEUE} from '@core/queue/queue.constants';

import {BankDisconnectRetryProcessor, BankDisconnectRetryService} from './bank-disconnect-retry.service';
import {BankingConsentRevocationService} from './banking-consent-revocation.service';
import {BankingEncryptionService} from './banking-encryption.service';
import {EnableBankingClient} from './enable-banking.client';

/** Leaf module so account deletion can revoke bank consents without importing BankingModule. */
@Module({
	imports: [BullModule.registerQueue({name: BANK_DISCONNECT_QUEUE}), OperatorAlertModule],
	providers: [
		EnableBankingClient,
		BankingEncryptionService,
		BankingConsentRevocationService,
		BankDisconnectRetryService,
		BankDisconnectRetryProcessor,
	],
	exports: [
		EnableBankingClient,
		BankingEncryptionService,
		BankingConsentRevocationService,
		BankDisconnectRetryService,
	],
})
export class BankingConsentRevocationModule {}
