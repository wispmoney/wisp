import {Logger} from '@nestjs/common';

import {ConfigurationService} from '@core/config/config.service';

import {BankingAuthorizationStateError} from '../errors/banking-authorization-state.error';
import {BankingEncryptionError} from '../errors/banking-encryption.error';
import {bankSyncUnavailable} from '../errors/banking.error';
import {providerErrorCode} from '../sync/bank-sync-failure';
import {BankingConnectionLock} from '../sync/banking-connection-lock.service';
import {EnableBankingClientError} from '../sync/enable-banking.client';

export function isBankingIntegrationEnabled(configurationService: ConfigurationService): boolean {
	return configurationService.get?.('BANKING_INTEGRATION_ENABLED') !== false;
}

export function ensureBankingIntegrationEnabled(configurationService: ConfigurationService): void {
	if (!isBankingIntegrationEnabled(configurationService)) {
		throw bankSyncUnavailable();
	}
}

export function safeErrorCode(error: unknown): string {
	if (error instanceof EnableBankingClientError) return providerErrorCode(error);
	if (error instanceof BankingAuthorizationStateError) return `authorization_state_${error.code}`;
	if (error instanceof BankingEncryptionError) return `encryption_${error.code}`;
	return 'internal_error';
}

export async function releaseLockSafely(lock: BankingConnectionLock, logger: Logger, warning: string): Promise<void> {
	lock.stop();
	try {
		await lock.release();
	} catch (error) {
		logger.warn(`${warning}: ${safeErrorCode(error)}`);
	}
}
