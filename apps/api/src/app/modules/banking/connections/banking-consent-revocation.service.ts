import {Injectable, Logger} from '@nestjs/common';

import type {BankConnection} from '../bank-connection.entity';
import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import {BankingEncryptionError} from '../errors/banking-encryption.error';
import {EnableBankingClient} from '../sync/enable-banking.client';
import {BankingEncryptionService} from './banking-encryption.service';
import type {PendingProviderDelete} from './pending-provider-delete.entity';
import {EnableBankingDeleteAdapter, ProviderDeleteAdapter} from './provider-delete-adapter';

export const CONSENT_REVOCATION_TIMEOUT_MS = 10_000;

@Injectable()
export class BankingConsentRevocationService {
	private readonly logger = new Logger(BankingConsentRevocationService.name);
	private readonly adapters: ReadonlyMap<string, ProviderDeleteAdapter>;

	constructor(
		enableBankingClient: EnableBankingClient,
		private readonly encryptionService: BankingEncryptionService,
	) {
		this.adapters = new Map([
			[BANK_CONNECTION_PROVIDERS.ENABLE_BANKING, new EnableBankingDeleteAdapter(enableBankingClient)],
		]);
	}

	async revokeSessions(connections: readonly Pick<BankConnection, 'providerSessionId'>[]): Promise<string[]> {
		const encryptedSessionIds = connections.flatMap(({providerSessionId}) =>
			providerSessionId ? [providerSessionId] : [],
		);
		if (!encryptedSessionIds.length) return [];

		const signal = AbortSignal.timeout(CONSENT_REVOCATION_TIMEOUT_MS);
		const failures = await Promise.all(
			encryptedSessionIds.map(async (encrypted) => {
				const failure = await this.revokeSession(encrypted, signal);
				if (failure) this.logger.warn(`Bank consent revocation failed: ${failure}`);
				return failure ? [encrypted] : [];
			}),
		);
		return failures.flat();
	}

	private revokeSession(encryptedSessionId: string, signal?: AbortSignal): Promise<string | null> {
		return this.deleteAtProvider(
			{provider: BANK_CONNECTION_PROVIDERS.ENABLE_BANKING, kind: 'session', reference: encryptedSessionId},
			signal,
		);
	}

	async deleteAtProvider(
		{provider, kind, reference}: Pick<PendingProviderDelete, 'provider' | 'kind' | 'reference'>,
		signal?: AbortSignal,
	): Promise<string | null> {
		const adapter = this.adapters.get(provider);
		if (!adapter) return 'unknown_provider';
		let decrypted: string;
		try {
			decrypted = this.encryptionService.decrypt(reference);
		} catch (error) {
			return error instanceof BankingEncryptionError ? `encryption_${error.code}` : 'internal_error';
		}
		return adapter.delete(kind, decrypted, signal);
	}
}
