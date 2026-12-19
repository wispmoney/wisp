export function getBankTransactionDisplayDescription({
	description,
	counterpartyName,
}: {
	description?: string | null;
	counterpartyName?: string | null;
}): string {
	const normalizedDescription = normalizeBankTransactionText(description);
	const normalizedCounterpartyName = normalizeBankTransactionText(counterpartyName);

	if (!normalizedDescription) return normalizedCounterpartyName || 'Transaction';

	const collectedBusinessName = extractProcessorCollectedBusinessName({
		description: normalizedDescription,
		counterpartyName: normalizedCounterpartyName,
	});
	if (collectedBusinessName) return collectedBusinessName;

	const structuredCounterpartyName = extractStructuredCounterpartyName(normalizedDescription);
	if (structuredCounterpartyName) return normalizedCounterpartyName || structuredCounterpartyName;

	const cardMerchantName = extractCardMerchantName(normalizedDescription);
	if (cardMerchantName) return cardMerchantName;

	if (normalizedCounterpartyName && normalizedDescription.length > 80) {
		return normalizedCounterpartyName;
	}

	return normalizedDescription;
}

export function normalizeBankTransactionText(value: string | null | undefined): string | null {
	const normalizedValue = value?.replace(/\s+/g, ' ').trim();
	return normalizedValue || null;
}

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

const PAYMENT_PROCESSOR_NAME_PATTERN =
	/^(?:stichting\s+)?(?:paypal|mollie|adyen|stripe|klarna|tikkie|buckaroo|sumup|worldline|ccv|multisafepay|pay\.nl|riverty|afterpay|ginger payments)\b/i;

export function isPaymentProcessorName(name: string): boolean {
	return PAYMENT_PROCESSOR_NAME_PATTERN.test(name);
}

const REMITTANCE_NARRATIVE_PREFIX_PATTERN =
	/^(?:invoice|factuur|payment|betaling|reference|kenmerk|order|periode|period)\b/i;
const DIRECT_DEBIT_LEGAL_FORM =
	'(?:b\\.?\\s?v\\.?|n\\.\\s?v\\.|gmbh|ltd\\.?|limited|inc\\.?|llc|plc|s\\.?\\s?(?:a\\.?\\s?)?r\\.?\\s?l\\.?|s\\.\\s?c\\.\\s?a\\.)';
const DIRECT_DEBIT_BUSINESS_PATTERN = new RegExp(
	`^([\\p{L}\\p{M}][\\p{L}\\p{M} &'’().,-]*?\\s+${DIRECT_DEBIT_LEGAL_FORM})(?=(?:\\s+[\\p{L}\\p{M}][\\p{L}\\p{M} .'-]*)?:|$)`,
	'iu',
);
const DIRECT_DEBIT_LEGAL_FORM_PATTERN = new RegExp(`\\s+${DIRECT_DEBIT_LEGAL_FORM}(?=[\\s,]|$)`, 'gi');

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

export const CARD_PREFIX_PATTERN = /^(?:bea|gea),\s*(?:(?:google|apple|garmin|fitbit)\s+pay\s+|betaalpas\s+)?/i;
const CARD_DETAILS_START_PATTERN = /,\s*pas\s*\d|\snr:|,\s*\d{2}[./]\d{2}[./]\d{2}\//i;
const PAYMENT_PROCESSOR_PREFIX_PATTERN = /^(?:bck|ccv|sumup|sq|zettle|iz|msp)\s?\*\s*/i;

// ABN AMRO: a card line reads "BEA, Google Pay BCK*Example Rail 201,PAS123 NR:..., 01.02.26/10:00 CITY".
export function extractCardMerchantName(description: string): string | null {
	if (!CARD_PREFIX_PATTERN.test(description)) return null;
	const line = description.replace(CARD_PREFIX_PATTERN, '');
	const detailsStart = line.search(CARD_DETAILS_START_PATTERN);
	return normalizeBankTransactionText(
		(detailsStart === -1 ? line : line.slice(0, detailsStart)).replace(PAYMENT_PROCESSOR_PREFIX_PATTERN, ''),
	);
}
