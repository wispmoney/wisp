import {normalizeIban} from '../../../banking/own-transfer/iban';
import {DescriptionFields, splitOnKeys} from '../values/description-fields';

export type InformationFields = DescriptionFields & {description: string | null};

/**
 * MT940: the German (DK) layout of `:86:` is a three-digit transaction code, then subfields `?nn`, `?` or another
 * separator.
 */
const GERMAN_LAYOUT = /^\d{3}([^\p{L}\p{N}\s/.,:+\-'()])\d{2}/u;
/** MT940: a German purpose or name subfield this long is full, so the next one continues it without a space. */
const GERMAN_SUBFIELD_WIDTH = 27;
const GERMAN_PURPOSE = /^(2\d|6[0-3])$/;
const GERMAN_NAME = /^3[23]$/;
const GERMAN_POSTING_TEXT = '00';
const GERMAN_ACCOUNT = '31';
const SEPA_KEYWORD = /^(EREF|KREF|MREF|CRED|DEBT|SVWZ|ABWA|ABWE|COAM|OAMT|IBAN|BIC)\+/;

/**
 * MT940: the codes of the SWIFT-style layout (`/EREF/…/CNTP/…/REMI/…`), as the field guides of SWIFT and its banks
 * name them.
 */
const SLASH_KEYS = [
	'EREF',
	'KREF',
	'MREF',
	'PREF',
	'MARF',
	'CSID',
	'CNTP',
	'BENM',
	'BENB',
	'ORDP',
	'NAME',
	'ADDR',
	'IBAN',
	'BIC',
	'REMI',
	'ISDT',
	'RTRN',
	'PURP',
	'ULTC',
	'ULTD',
	'ULTB',
	'TRTP',
	'BUSP',
	'SVCL',
	'ACCW',
	'CHGS',
	'EXCH',
	'OCMT',
];
const SLASH_KEY = new RegExp(`/(${SLASH_KEYS.join('|')})/`, 'g');
const SLASH_START = new RegExp(`^/?(${SLASH_KEYS.join('|')})/`);
const LAST_WORD = /[?\s]([^?\s]+)$/;
const LEADING_ACCOUNT = /^([A-Z]{2}\d{2}[A-Z0-9]{11,30})(?:\s+(.*))?$/;
/**
 * MT940: Polish keywords name the other party in free text, up to the next `;`: the payer of a credit (`OD:`,
 * `Nadawca:`) and the payee of a debit (`DLA:`, `Odbiorca:`). The other direction's keyword names the account holder.
 */
const PARTY_KEYWORDS = {
	credit: /(?:^|[;\s])(?:OD|NADAWCA)\s*:([^;]*)/iu,
	debit: /(?:^|[;\s])(?:DLA|ODBIORCA)\s*:([^;]*)/iu,
};
const NOT_PROVIDED = 'NOTPROVIDED';

/**
 * MT940: an `:86:` field (its lines, the first without the tag) follows one of three published layouts banks use:
 *
 * - German `?nn` subfields (DK): posting text in `?00`, purpose in `?20` to `?29` and `?60` to `?63` with SEPA
 *   keywords such as `EREF+` and `SVWZ+`, the account in `?31` and the name in `?32` and `?33`.
 * - SWIFT-style codes (`/EREF/`, `/CNTP/account/BIC/name/city/`, `/BENM//NAME/`, `/ORDP//NAME/`, `/REMI/`, and
 *   `/ORDP/name?city` on a credit or `/BENM/name?account` on a debit, `?` or a space standing for a line break),
 *   written continuously, the first code's slash sometimes left out.
 * - Free text, in any shape; Polish banks name the other party by keywords (`PARTY_KEYWORDS`).
 */
// apps/api/docs/file-import-formats.md, "Statement file formats": free text names the counterparty only by a leading
// IBAN or a Polish keyword.
export function informationFields(lines: readonly string[], credit: boolean): InformationFields {
	const joined = lines.join('');
	const separator = GERMAN_LAYOUT.exec(joined)?.[1];
	if (separator) return germanFields(joined, separator);
	const trimmed = joined.trim();
	if (SLASH_START.test(trimmed)) return slashFields(trimmed.startsWith('/') ? trimmed : `/${trimmed}`, credit);
	return freeTextFields(lines, credit);
}

function germanFields(text: string, separator: string): InformationFields {
	const subfields = text
		.split(separator)
		.slice(1)
		.map((part) => ({code: part.slice(0, 2), value: part.slice(2)}));
	const values = (pattern: RegExp) => subfields.filter(({code}) => pattern.test(code)).map(({value}) => value);
	// MT940: a SEPA keyword starts a subfield of its own; any other subfield continues the element before it.
	const elements: {keyword: string | null; subfields: string[]}[] = [];
	for (const value of values(GERMAN_PURPOSE)) {
		const keyword = SEPA_KEYWORD.exec(value)?.[1] ?? null;
		if (keyword || elements.length === 0) elements.push({keyword, subfields: [value]});
		else elements.at(-1)!.subfields.push(value);
	}
	const elementText = ({keyword, subfields: parts}: (typeof elements)[number]) =>
		joinSubfields(parts).slice(keyword ? keyword.length + 1 : 0);
	const element = (keyword: string) => {
		const found = elements.find((candidate) => candidate.keyword === keyword);
		return found ? clean(elementText(found)) : null;
	};
	const purpose = clean(elements.map((found) => joinSubfields(found.subfields)).join(' '));
	const reference = element('EREF');
	const hasKeywords = elements.some(({keyword}) => keyword);
	return {
		counterpartyName: clean(joinSubfields(values(GERMAN_NAME))),
		counterpartyIban: normalizeIban(subfields.find(({code}) => code === GERMAN_ACCOUNT)?.value),
		remittanceInformation: hasKeywords ? element('SVWZ') : purpose,
		referenceNumber: reference && reference.toUpperCase() !== NOT_PROVIDED ? reference : null,
		description: clean([subfields.find(({code}) => code === GERMAN_POSTING_TEXT)?.value, purpose].join(' ')),
	};
}

function joinSubfields(subfields: readonly string[]): string {
	return subfields
		.map((value, index) =>
			index < subfields.length - 1 && value.length < GERMAN_SUBFIELD_WIDTH ? `${value} ` : value,
		)
		.join('');
}

function clean(text: string | null | undefined): string | null {
	return text?.replace(/\s+/g, ' ').trim() || null;
}

function slashFields(text: string, credit: boolean): InformationFields {
	const cleanValue = (value: string) => value.replace(/\/+$/, '').trim();
	const values = splitOnKeys(text, SLASH_KEY, cleanValue);
	// MT940: CNTP is account/BIC/name/city.
	const counterparty = values.get('CNTP')?.split('/') ?? [];
	const party = partyFields(values.get(credit ? 'ORDP' : 'BENM') ?? '');
	const reference = values.get('EREF');
	const matches = [...text.matchAll(SLASH_KEY)];
	const description = matches.map((match, index) => {
		const value = cleanValue(text.slice(match.index + match[0].length, matches[index + 1]?.index ?? text.length));
		// MT940: BENB is the BIC of the payee's bank.
		if (match[1] === 'BENB' || value.toUpperCase() === NOT_PROVIDED) return null;
		if (match[1] === 'REMI') return remittance(value);
		return match[1] === 'CNTP' ? value.split('/').join(' ') : value;
	});
	return {
		counterpartyName: values.get('NAME') || counterparty[2]?.trim() || party.name,
		counterpartyIban: normalizeIban(values.get('IBAN') || counterparty[0] || party.iban),
		remittanceInformation: remittance(values.get('REMI')),
		referenceNumber: reference && reference.toUpperCase() !== NOT_PROVIDED ? reference : null,
		description: clean(description.filter(Boolean).join(' ')),
	};
}

/**
 * MT940: without a NAME code, the payer (credit) or payee (debit) code holds the name, then `?` or a space and the
 * account, or `?` and the city.
 */
function partyFields(text: string): {name: string | null; iban: string | null} {
	const last = LAST_WORD.exec(text);
	const iban = normalizeIban(last?.[1]);
	const name = last && iban ? text.slice(0, last.index) : text;
	return {name: name.split('?')[0].trim() || null, iban};
}

/** MT940: `/REMI/` holds the text, or `USTD//text` (unstructured) or `STRD/issuer type/reference` (structured). */
function remittance(value: string | undefined): string | null {
	if (!value) return null;
	const unstructured = /^USTD\/+(.*)$/s.exec(value);
	if (unstructured) return unstructured[1].trim() || null;
	const structured = /^STRD\/(?:[^/]*\/+)?(.*)$/s.exec(value);
	if (structured) return structured[1].trim() || null;
	return value;
}

function freeTextFields(lines: readonly string[], credit: boolean): InformationFields {
	const trimmed = lines.map((line) => line.trim());
	const description = trimmed.filter(Boolean).join(' ') || null;
	const account = LEADING_ACCOUNT.exec(trimmed[0] ?? '');
	const keyword = PARTY_KEYWORDS[credit ? 'credit' : 'debit'].exec(description ?? '')?.[1];
	return {
		counterpartyName: clean(account ? account[2] : keyword),
		counterpartyIban: normalizeIban(account?.[1]),
		remittanceInformation: null,
		referenceNumber: null,
		description,
	};
}
