import {
	BANK_TRANSACTION_DIRECTIONS,
	type BankTransactionDirection,
	type CreditDebitIndicator,
	toBankTransactionDirection,
} from '../bank-transaction-direction';
import {
	extractCardMerchantName,
	extractProcessorCollectedBusinessName,
	extractStructuredCounterpartyName,
	isPaymentProcessorName,
	normalizeBankTransactionText,
} from '../bank-transaction-display';
import {BANK_TRANSACTION_TYPES} from '../bank-transaction-type';

type MerchantKeyText = {
	description?: string | null;
	counterpartyName?: string | null;
};

type CardPaymentEvidence = {description?: string | null; transactionType?: string | null};

type MerchantKeyTransaction = MerchantKeyText & CardPaymentEvidence & {creditDebitIndicator: CreditDebitIndicator};

const TRAILING_TERMINAL_NUMBER_PATTERN = /\s\d{1,5}$/;
// apps/api/docs/categorization.md, "Key normalization": a glued terminal number is four or five digits right after a letter.
const GLUED_TERMINAL_NUMBER_PATTERN = /(?<=\p{L})\d{4,5}$/u;
// apps/api/docs/categorization.md, "Key normalization": a card payment's till code is a spaced C and one or two digits.
const TILL_CODE_PATTERN = /(?<=\S)\s+c\d{1,2}$/i;
// apps/api/docs/categorization.md, "Key normalization": banks cut a processor tail at varying lengths, so the whole tail goes.
const PROCESSOR_SUFFIX_PATTERN = /([^\s,;])[\s,;]+(?:via|by)(?:\s[\s\S]*)?$/i;
const MULTI_WORD_PATTERN = /\S\s+\S/;
const LEGAL_FORM_PATTERN =
	/([^\s,])[\s,]+(?:b\.?\s?v\.?|n\.\s?v\.|gmbh|ltd\.?|limited|s\.?\s?(?:a\.?\s?)?r\.?\s?l\.?|s\.?\s?c\.?\s?a\.?|inc\.?|llc|plc)$/i;
const SHORT_LEGAL_FORM_PATTERN = /([^\s,])[\s,]+(?:NV|AB|AG|SA|SE|S A|A\.B\.|A\.G\.|S\.A\.)$/;
const ENTITY_WORDS = '\\(?(?:eu|europe|benelux|nederland|netherlands|payments)\\)?';
const ENTITY_WORD_PATTERN = new RegExp(`^${ENTITY_WORDS}$`, 'i');
const NAME_SEPARATOR = /[\s,]/;
// apps/api/docs/categorization.md, "Key normalization": a name cut mid-word can leave one letter of a legal form after an entity word.
const TRUNCATED_LEGAL_FORM_PATTERN = new RegExp(`([^\\s,])[\\s,]+${ENTITY_WORDS}\\s+[bglns]\\.?$`, 'i');
const TRAILING_SEPARATOR = /[\s,;]/;

// apps/api/docs/categorization.md, "Merchant identity": a change to the key's output needs a migration that backfills stored keys.
export function getBankTransactionMerchantKey(transaction: MerchantKeyTransaction): string | null {
	const description = normalizeBankTransactionText(transaction.description);
	const entityName = getEntityName(transaction, description);
	const direction = toBankTransactionDirection(transaction.creditDebitIndicator);
	const fullName = entityName ?? extractTransferPayeeName(description, direction) ?? description;
	const name = fullName && stripTillCode(fullName, transaction);
	if (!name || isPaymentProcessorName(name.toLowerCase())) return null;
	const key = (entityName || endsWithLegalForm(name) ? stripLegalEntity(name) : name)
		.toLowerCase()
		.normalize('NFKD')
		.replace(/\p{M}/gu, '');

	return `${direction}:${key}`;
}

export function stripTillCode(name: string, {description, transactionType}: CardPaymentEvidence): string {
	const isCardPayment =
		transactionType === BANK_TRANSACTION_TYPES.CARD_PAYMENT ||
		extractCardMerchantName(normalizeBankTransactionText(description) ?? '') !== null;
	return isCardPayment ? name.replace(TILL_CODE_PATTERN, '') : name;
}

export function parseMerchantKey(key: string): {direction: BankTransactionDirection; name: string} {
	const separator = key.indexOf(':');
	return {direction: key.slice(0, separator) as BankTransactionDirection, name: key.slice(separator + 1)};
}

function extractTransferPayeeName(description: string | null, direction: BankTransactionDirection): string | null {
	const pattern = direction === 'EXPENSE' ? /^transfer to\s+(\S+\s+\S.*)$/i : /^transfer from\s+(\S+\s+\S.*)$/i;
	return description ? (pattern.exec(description)?.[1] ?? null) : null;
}

export function isTransferDescriptionMerchantKey(transaction: MerchantKeyText): boolean {
	const description = normalizeBankTransactionText(transaction.description);
	return !getEntityName(transaction, description) && isTransferDescription(description);
}

export function isTransferDescription(description: string | null | undefined): boolean {
	return /^transfer (?:to|from)\s+\S/i.test(normalizeBankTransactionText(description) ?? '');
}

function getEntityName(transaction: MerchantKeyText, description: string | null): string | null {
	const counterpartyName =
		normalizeBankTransactionText(transaction.counterpartyName) ??
		(description ? extractStructuredCounterpartyName(description) : null);
	return (
		getCardMerchantName(description) ??
		extractProcessorCollectedBusinessName(transaction) ??
		(counterpartyName ? stripProcessorTail(counterpartyName) : null)
	);
}

export function getMerchantKeyName(merchantKey: string | null | undefined): string | null {
	return merchantKey?.slice(merchantKey.indexOf(':') + 1) || null;
}

export function getMerchantKeysForName(name: string): string[] {
	return Object.values(BANK_TRANSACTION_DIRECTIONS).map((direction) => `${direction}:${name}`);
}

const MIN_LEADING_NAME_LENGTH = 4;
const MAX_LEADING_NAME_WORDS = 8;

export function getLeadingMerchantKeys(merchantKey: string): string[] {
	const {direction, name} = parseMerchantKey(merchantKey);
	return [...name.matchAll(/[\s*,/-]+/g)]
		.slice(0, MAX_LEADING_NAME_WORDS)
		.map(({index}) => name.slice(0, index))
		.filter((leading) => leading.length >= MIN_LEADING_NAME_LENGTH)
		.reverse()
		.map((leading) => `${direction}:${leading}`);
}

function stripProcessorTail(name: string): string {
	const stripped = name.replace(PROCESSOR_SUFFIX_PATTERN, '$1');
	return MULTI_WORD_PATTERN.test(stripped) ? stripped : name;
}

export function endsWithLegalForm(name: string): boolean {
	return stripLegalEntity(name) !== trimTrailingSeparators(name);
}

function trimTrailingSeparators(name: string): string {
	let end = name.length;
	while (end > 0 && TRAILING_SEPARATOR.test(name[end - 1])) end--;
	return name.slice(0, end);
}

function stripLegalEntity(name: string): string {
	const trimmed = trimTrailingSeparators(name);
	if (!trimmed) return name;
	// apps/api/docs/categorization.md, "Key normalization": a two-letter form in an all-caps name goes only when two words remain.
	const shortForm = (value: string) => {
		const stripped = value.replace(SHORT_LEGAL_FORM_PATTERN, '$1');
		return value !== value.toUpperCase() || MULTI_WORD_PATTERN.test(stripped) ? stripped : value;
	};
	const stripped = [
		(value: string) => value.replace(LEGAL_FORM_PATTERN, '$1'),
		shortForm,
		(value: string) => value.replace(TRUNCATED_LEGAL_FORM_PATTERN, '$1'),
	].reduce((value, strip) => (value === trimmed ? strip(value) : value), trimmed);
	if (stripped === trimmed || !stripped.trim()) return trimmed;
	return stripTrailingEntityWords(stripped);
}

function stripTrailingEntityWords(name: string): string {
	let end = name.length;
	for (;;) {
		let wordStart = end;
		while (wordStart > 0 && !NAME_SEPARATOR.test(name[wordStart - 1])) wordStart--;
		let separatorStart = wordStart;
		while (separatorStart > 0 && NAME_SEPARATOR.test(name[separatorStart - 1])) separatorStart--;
		if (separatorStart === 0 || separatorStart === wordStart) break;
		if (!ENTITY_WORD_PATTERN.test(name.slice(wordStart, end))) break;
		end = separatorStart;
	}
	return name.slice(0, end);
}

// apps/api/docs/categorization.md, "Key normalization": card terminals append their number, so it goes.
function getCardMerchantName(description: string | null): string | null {
	const name = description ? extractCardMerchantName(description) : null;
	return name
		? normalizeBankTransactionText(
				name
					.replace(TILL_CODE_PATTERN, '')
					.replace(TRAILING_TERMINAL_NUMBER_PATTERN, '')
					.replace(GLUED_TERMINAL_NUMBER_PATTERN, ''),
			)
		: null;
}
