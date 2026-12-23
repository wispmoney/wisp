import type {BankTransactionType} from '@wisp/contracts';

import {normalizeBankTransactionText} from '../banking.utils';
import {PAYMENT_PROCESSOR_PREFIX_PATTERN} from './payment-processors';

export const CARD_PREFIX_PATTERN = /^(?:bea|gea),\s*(?:(?:google|apple|garmin|fitbit)\s+pay\s+|betaalpas\s+)?/i;
const CARD_DETAILS_START_PATTERN = /,\s*pas\s*\d|\snr:|,\s*\d{2}[./]\d{2}[./]\d{2}\//i;

// ABN AMRO: a card line reads "BEA, Google Pay BCK*Example Rail 201,PAS123 NR:..., 01.02.26/10:00 CITY".
export function extractCardMerchantName(description: string): string | null {
	if (!CARD_PREFIX_PATTERN.test(description)) return null;
	const line = description.replace(CARD_PREFIX_PATTERN, '');
	const detailsStart = line.search(CARD_DETAILS_START_PATTERN);
	return normalizeBankTransactionText(
		(detailsStart === -1 ? line : line.slice(0, detailsStart)).replace(PAYMENT_PROCESSOR_PREFIX_PATTERN, ''),
	);
}

// Enable Banking: numeric mutation codes are each bank's own.
export const ABN_AMRO_CODE_TYPES: Record<string, BankTransactionType> = {
	'426': 'CARD_PAYMENT',
};
