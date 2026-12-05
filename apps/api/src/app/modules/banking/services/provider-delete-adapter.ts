import {classifyProviderFailure} from '../bank-sync-failure';
import type {ProviderDeleteKind} from '../pending-provider-delete.entity';
import {EnableBankingClient, EnableBankingClientError} from './enable-banking.client';

/**
 * Deletes one reference at one bank data provider. Resolves null once the provider confirms it gone or reports it
 * already gone, else the failure by code only, never the reference or the provider's message.
 */
export type ProviderDeleteAdapter = {
	delete(kind: ProviderDeleteKind, reference: string, signal?: AbortSignal): Promise<string | null>;
};

/** Enable Banking deletes sessions only; deleting one closes its bank consent where the bank supports it. */
export class EnableBankingDeleteAdapter implements ProviderDeleteAdapter {
	constructor(private readonly client: EnableBankingClient) {}

	async delete(kind: ProviderDeleteKind, reference: string, signal?: AbortSignal): Promise<string | null> {
		if (kind !== 'session') return `unsupported_kind_${kind}`;
		try {
			await this.client.deleteSession(reference, signal);
			return null;
		} catch (error) {
			if (!(error instanceof EnableBankingClientError)) return 'internal_error';
			if (error.providerStatus === 404 || classifyProviderFailure(error) === 'session_ended') return null;
			// The provider's error field is free text and may echo the reference; only a word-like code is kept.
			const code = `provider_${/^[A-Za-z_]{1,64}$/.test(error.code) ? error.code : 'unrecognized_error'}`;
			return error.providerStatus === undefined ? code : `${code} (HTTP ${error.providerStatus})`;
		}
	}
}
