import {Injectable, Logger} from '@nestjs/common';

import type {BankConnection} from '../bank-connection.entity';
import {BankingEncryptionError} from '../errors/banking-encryption.error';
import type {PendingProviderDelete} from '../pending-provider-delete.entity';
import {BankingEncryptionService} from './banking-encryption.service';
import {BANK_CONNECTION_PROVIDERS} from './banking-sync.constants';
import {EnableBankingClient} from './enable-banking.client';
import {EnableBankingDeleteAdapter, ProviderDeleteAdapter} from './provider-delete-adapter';

/** Upper bound for revoking all of one removal's sessions, so a slow provider cannot hold up a deletion. */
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

	/**
	 * Deletes each connection's provider session, which closes the bank consent, in parallel and within
	 * CONSENT_REVOCATION_TIMEOUT_MS. Best-effort: a session the provider no longer has counts as revoked, and any
	 * other failure is logged by code only and never thrown, so the caller's local deletion goes ahead. Resolves the
	 * encrypted session ids the provider did not confirm, for the caller to record as pending provider deletes.
	 */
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

	/** Deletes one Enable Banking session; resolves null once it is gone, else the failure by code only. */
	revokeSession(encryptedSessionId: string, signal?: AbortSignal): Promise<string | null> {
		return this.deleteAtProvider(
			{provider: BANK_CONNECTION_PROVIDERS.ENABLE_BANKING, kind: 'session', reference: encryptedSessionId},
			signal,
		);
	}

	/**
	 * Decrypts the reference and asks its provider's adapter to delete it; resolves null once it is gone, else the
	 * failure by code only. A failure starting `encryption_` will not change on a later try.
	 */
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
