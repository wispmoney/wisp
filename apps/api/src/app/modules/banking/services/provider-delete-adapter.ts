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
			const code = `provider_${error.code.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`;
			return error.providerStatus === undefined ? code : `${code} (HTTP ${error.providerStatus})`;
		}
	}
}
