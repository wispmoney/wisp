import type {BankLogoReference} from '@wisp/contracts';

export function bankLogoReference(name: string, country: string): BankLogoReference {
	return {
		metadataUrl: `/bank-connections/aspsps/logos/${encodeURIComponent(country)}/${Buffer.from(name).toString('base64url')}`,
	};
}

export function bankLogoName(segment: string): string {
	return Buffer.from(segment, 'base64url').toString('utf8');
}
