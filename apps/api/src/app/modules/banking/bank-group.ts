import {BANK_CONNECTION_PROVIDERS} from './services/banking-sync.constants';

export type BankGroup = string | null;

export function bankGroupOf({
	connectionId,
	provider,
	bankIdentity,
}: {
	connectionId: string;
	provider: string;
	bankIdentity: string | null;
}): BankGroup {
	if (provider !== BANK_CONNECTION_PROVIDERS.FILE) return connectionId;
	return bankIdentity === null ? null : `${connectionId}:${bankIdentity}`;
}
