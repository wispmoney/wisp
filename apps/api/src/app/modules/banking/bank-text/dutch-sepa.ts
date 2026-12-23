import {normalizeBankTransactionText} from '../banking.utils';
import {DIRECT_DEBIT_BUSINESS_PATTERN, DIRECT_DEBIT_LEGAL_FORM_PATTERN} from './company-forms';
import {normalizeIban} from './iban';
import {isPaymentProcessorName} from './payment-processors';

// SEPA: Dutch banks write "SEPA ... Naam: <payee> Omschrijving: <note> Kenmerk: <reference>".
const SEPA_TRAILING_LABELS = 'kenmerk|machtiging|iban|bic';
const SEPA_FIELD_LABEL = `(?:omschrijving|${SEPA_TRAILING_LABELS}):`;
// SEPA: only the first "Naam:" names the payee; a later one belongs to the remittance text.
const SEPA_NAME_PATTERN = new RegExp(
	`^sepa\\b.*?\\bnaam:(?:\\s*(?=${SEPA_FIELD_LABEL})|\\s*(.*?)(?=\\s+${SEPA_FIELD_LABEL}|$))`,
	'i',
);

export function extractStructuredCounterpartyName(description: string): string | null {
	const match = description.match(SEPA_NAME_PATTERN);
	return match?.[1]?.trim() || null;
}

const SEPA_DESCRIPTION_IBAN = /^SEPA\b.*?\bIBAN:\s*([A-Z]{2}\d{2}[A-Z0-9]{11,30})\b/is;

export function parseSepaDescriptionIban(description: string | null | undefined): string | null {
	const match = description?.trim().match(SEPA_DESCRIPTION_IBAN);
	return normalizeIban(match?.[1]);
}

const REMITTANCE_NARRATIVE_PREFIX_PATTERN =
	/^(?:invoice|factuur|payment|betaling|reference|kenmerk|order|periode|period)\b/i;

// SEPA: a processor's direct-debit remittance can name the business it collects for.
export function extractProcessorCollectedBusinessName({
	description,
	counterpartyName,
}: {
	description?: string | null;
	counterpartyName?: string | null;
}): string | null {
	const text = normalizeBankTransactionText(description);
	if (!text || !/^sepa\s+incasso\b/i.test(text)) return null;
	const structuredName = extractStructuredCounterpartyName(text);
	if (!structuredName || !isPaymentProcessorName(structuredName)) return null;
	const counterparty = normalizeBankTransactionText(counterpartyName);
	if (counterparty && !isPaymentProcessorName(counterparty)) return null;
	const remittance = readSepaRemittance(text);
	if (!remittance || REMITTANCE_NARRATIVE_PREFIX_PATTERN.test(remittance)) return null;
	if (remittance.split(':', 1)[0].match(DIRECT_DEBIT_LEGAL_FORM_PATTERN)?.length !== 1) return null;
	const businessName = remittance.match(DIRECT_DEBIT_BUSINESS_PATTERN)?.[1] ?? null;
	return businessName && !isPaymentProcessorName(businessName) ? businessName : null;
}

const SEPA_REMITTANCE_END_PATTERN = new RegExp(`\\s(?:${SEPA_TRAILING_LABELS}|naam):`, 'i');

function readSepaRemittance(text: string): string | null {
	const found = /\bomschrijving:/i.exec(text);
	if (!found) return null;
	const value = text.slice(found.index + found[0].length);
	const end = value.search(SEPA_REMITTANCE_END_PATTERN);
	return (end === -1 ? value : value.slice(0, end)).trim();
}
