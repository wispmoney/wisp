// apps/api/docs/categorization.md, "Merchant identity": a change to the key's output needs a migration that backfills stored keys.
const DIRECT_DEBIT_LEGAL_FORM =
	'(?:b\\.?\\s?v\\.?|n\\.\\s?v\\.|gmbh|ltd\\.?|limited|inc\\.?|llc|plc|s\\.?\\s?(?:a\\.?\\s?)?r\\.?\\s?l\\.?|s\\.\\s?c\\.\\s?a\\.)';
export const DIRECT_DEBIT_BUSINESS_PATTERN = new RegExp(
	`^([\\p{L}\\p{M}][\\p{L}\\p{M} &'’().,-]*?\\s+${DIRECT_DEBIT_LEGAL_FORM})(?=(?:\\s+[\\p{L}\\p{M}][\\p{L}\\p{M} .'-]*)?:|$)`,
	'iu',
);
export const DIRECT_DEBIT_LEGAL_FORM_PATTERN = new RegExp(`\\s+${DIRECT_DEBIT_LEGAL_FORM}(?=[\\s,]|$)`, 'gi');

export const LEGAL_FORM_PATTERN =
	/([^\s,])[\s,]+(?:b\.?\s?v\.?|n\.\s?v\.|gmbh|ltd\.?|limited|s\.?\s?(?:a\.?\s?)?r\.?\s?l\.?|s\.?\s?c\.?\s?a\.?|inc\.?|llc|plc)$/i;
export const SHORT_LEGAL_FORM_PATTERN = /([^\s,])[\s,]+(?:NV|AB|AG|SA|SE|S A|A\.B\.|A\.G\.|S\.A\.)$/;
const ENTITY_WORDS = '\\(?(?:eu|europe|benelux|nederland|netherlands|payments)\\)?';
export const ENTITY_WORD_PATTERN = new RegExp(`^${ENTITY_WORDS}$`, 'i');
// apps/api/docs/categorization.md, "Key normalization": a name cut mid-word can leave one letter of a legal form after an entity word.
export const TRUNCATED_LEGAL_FORM_PATTERN = new RegExp(`([^\\s,])[\\s,]+${ENTITY_WORDS}\\s+[bglns]\\.?$`, 'i');
