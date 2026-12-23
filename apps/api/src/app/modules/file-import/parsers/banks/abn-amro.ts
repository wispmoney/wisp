import {ibanRemainder, isValidIban, normalizeIban} from '../../../banking/bank-text/iban';
import {ParseRefusal} from '../parse-result';
import {DescriptionFields, splitOnKeys} from '../values/description-fields';

/** ABN AMRO: writes this BIC as the header of each MT940 statement. */
const ABN_AMRO_BIC = 'ABNANL2A';
const ABN_AMRO_BANK_CODE = 'ABNA';
const DESCRIPTION_LINE_WIDTH = 65;
const DESCRIPTION_SECOND_COLUMN = 33;

/**
 * ABN AMRO: its own exports write an account number (no IBAN, up to 10 digits), whose IBAN is `NL`, the check digits,
 * `ABNA` and the number padded to 10 digits.
 */
export function abnAmroIban(accountNumber: string): string | null {
	if (!/^\d{1,10}$/.test(accountNumber)) return null;
	const bban = `${ABN_AMRO_BANK_CODE}${accountNumber.padStart(10, '0')}`;
	const iban = `NL${String(98 - ibanRemainder(`${bban}NL00`)).padStart(2, '0')}${bban}`;
	return isValidIban(iban) ? iban : null;
}

const NO_FIELDS: DescriptionFields = {
	counterpartyName: null,
	counterpartyIban: null,
	remittanceInformation: null,
	referenceNumber: null,
};
const SLASH_KEYS = ['TRTP', 'IBAN', 'BIC', 'NAME', 'REMI', 'EREF', 'CSID', 'MARF', 'ORDP', 'BENM', 'ISDT', 'PREF'];
const SLASH_KEY = new RegExp(`/(${SLASH_KEYS.join('|')})/`, 'g');
const SLASH_START = new RegExp(`^/(${SLASH_KEYS.join('|')})/`);
const SEPA_LABELS = ['IBAN', 'BIC', 'Naam', 'Omschrijving', 'Kenmerk', 'Machtiging', 'Incassant'];
const COLUMN_START = `^(?:.{${DESCRIPTION_LINE_WIDTH}})*(?:.{${DESCRIPTION_SECOND_COLUMN}})?`;
const SEPA_LABEL = new RegExp(`(?<=${COLUMN_START}|\\s)(${SEPA_LABELS.join('|')}):`, 'gi');
const NOT_PROVIDED = 'NOTPROVIDED';

/**
 * ABN AMRO: writes the counterparty into the description of its MT940 and TXT exports, in one of two shapes:
 * `/TRTP/…/IBAN/…/NAME/…/REMI/…/EREF/…`, whose values may hold `/`, or
 * `SEPA …  IBAN: …  Naam: …  Omschrijving: …`, with labels in any case, each starting one of the two columns of a
 * 65-character line. Spaces pad a value to its column, so the next label follows a value that fills it without a space.
 * Other text (card payments, bank fees) names no counterparty.
 */
export function abnAmroDescriptionFields(text: string): DescriptionFields {
	if (SLASH_START.test(text)) {
		const values = splitOnKeys(text, SLASH_KEY, (value) => value.trim());
		const reference = values.get('EREF');
		return {
			counterpartyName: values.get('NAME') || null,
			counterpartyIban: normalizeIban(values.get('IBAN')),
			remittanceInformation: values.get('REMI') || null,
			referenceNumber: reference && reference.toUpperCase() !== NOT_PROVIDED ? reference : null,
		};
	}
	if (/^SEPA\s/i.test(text)) {
		const values = splitOnKeys(text, SEPA_LABEL, (value) => value.trim().replace(/\s+/g, ' '));
		return {
			counterpartyName: values.get('NAAM') || null,
			counterpartyIban: normalizeIban(values.get('IBAN')),
			remittanceInformation: values.get('OMSCHRIJVING') || null,
			referenceNumber: null,
		};
	}
	return NO_FIELDS;
}

/** ABN AMRO: lists CAMT.053 entries newest first. */
export function listsCamt053NewestFirst(bic: string | null): boolean {
	return bic?.startsWith(ABN_AMRO_BANK_CODE) ?? false;
}

export function isAbnAmroMt940(header: readonly string[]): boolean {
	return header.includes(ABN_AMRO_BIC);
}

/** ABN AMRO: writes its bare account number in an MT940 statement's `:25:`. */
export function abnAmroMt940Iban(account: string): string | null {
	if (!/^\d+$/.test(account)) return null;
	const iban = abnAmroIban(account);
	if (!iban) throw new ParseRefusal('parse_failed');
	return iban;
}

export type AbnAmroMt940Entry = {
	bookingDate: string;
	description: string | null;
	fields: DescriptionFields | null;
	detailsIban: null;
};

export function abnAmroMt940Entry(information: readonly string[][], statementDate: string): AbnAmroMt940Entry {
	const description = mt940Description(information.flat());
	return {
		// ABN AMRO: books an MT940 entry on the statement's day; its entry date repeats the value date.
		bookingDate: statementDate,
		description,
		fields: description ? abnAmroDescriptionFields(description) : null,
		detailsIban: null,
	};
}

function mt940Description(lines: readonly string[]): string | null {
	return (
		lines
			.map((line, index) => (index < lines.length - 1 ? line.padEnd(DESCRIPTION_LINE_WIDTH) : line))
			.join('')
			.trimEnd() || null
	);
}
