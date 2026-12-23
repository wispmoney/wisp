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

const CARD_LOCATION_PATTERN = /,\s*\d{2}[./]\d{2}[./]\d{2}\/\d{2}:\d{2}\s+(.+)$/i;
const COUNTRY_LABEL_PATTERN = /(?:^|[,\s])Land\s*:\s*/i;

// ABN AMRO: a card line ends in the place; abroad, `Land: <alpha-3>`, the amount, the rate and fees follow it.
export function extractCardLocation(description: string | null): {place: string; countryCode: string | null} | null {
	const location = normalizeBankTransactionText(description)?.match(CARD_LOCATION_PATTERN)?.[1];
	if (!location) return null;
	const [place, afterLabel] = location.split(COUNTRY_LABEL_PATTERN);
	return {place, countryCode: afterLabel?.match(/^[A-Z]{3}\b/i)?.[0] ?? null};
}

// Enable Banking: numeric mutation codes are each bank's own.
export const ABN_AMRO_CODE_TYPES: Record<string, BankTransactionType> = {
	'426': 'CARD_PAYMENT',
};
