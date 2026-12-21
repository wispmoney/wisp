import {z} from 'zod';

const PRESENTATION_SEQUENCE = /[^\uFE0F\uFE0E][\uFE0F\uFE0E]/g;
const SURROGATE_PAIR = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;

/** Characters as people count them: one written with two UTF-16 units, or followed by a variation selector, counts once. */
export const characterCount = (value: string) =>
	value.length - (value.match(PRESENTATION_SEQUENCE)?.length ?? 0) - (value.match(SURROGATE_PAIR)?.length ?? 0);

/** Text of `min` to `max` characters, counted by {@link characterCount}. */
export const characterText = (min: number, max: number) =>
	z
		.string()
		.refine(
			(value) => characterCount(value) >= min && characterCount(value) <= max,
			min === 0 ? `Must contain at most ${max} characters.` : `Must contain ${min} to ${max} characters.`,
		);

/** Text cut of surrounding spaces, then {@link characterText}. */
export const trimmedText = (min: number, max: number) => z.string().trim().pipe(characterText(min, max));

/** A password as sign-up and every password change accept it. */
export const passwordText = () => characterText(8, 255);

/** An optional field that reads null as left out. */
export const nullAsMissing = <T extends z.ZodType>(schema: T) =>
	schema
		.nullish()
		.transform((value) => value ?? undefined)
		.optional();

const FIRST_CALENDAR_DATE = '0100-01-01';

/** `YYYY-MM-DD`, a day that exists, from year 100 on. */
export const calendarDate = () => z.iso.date().refine((date) => date >= FIRST_CALENDAR_DATE, 'Invalid ISO date');

/** `YYYY-MM`, from 1900-01 to 2099-12. */
export const yearMonth = () => z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/);

const LOCAL_PART = /^[a-z\d!#$%&'*+\-/=?^_`{|}~\u00A1-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF]+$/i;
const QUOTED_LOCAL_PART =
	// eslint-disable-next-line no-control-regex -- a quoted local part may hold control characters
	/^([\s\x01-\x08\x0b\x0c\x0e-\x1f\x7f\x21\x23-\x5b\x5d-\x7e\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF]|(\\[\x01-\x09\x0b\x0c\x0d-\x7f\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF]))*$/i;
const TOP_LEVEL_DOMAIN = /^([a-z\u00A1-\u00A8\u00AA-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF]{2,}|xn[a-z0-9-]{2,})$/i;
const DOMAIN_LABEL = /^[a-z\u00a1-\uffff0-9-]+$/i;
const FULL_WIDTH_FORM = /[\uff01-\uff5e]/;

function utf8Length(value: string): number {
	try {
		return encodeURI(value).split(/%..|./).length - 1;
	} catch {
		return Infinity;
	}
}

function isDomain(domain: string): boolean {
	const labels = domain.split('.');
	const topLevel = labels[labels.length - 1];
	if (labels.length < 2 || !TOP_LEVEL_DOMAIN.test(topLevel) || /\s/.test(topLevel)) return false;
	return labels.every(
		(label) =>
			label.length <= 63 &&
			DOMAIN_LABEL.test(label) &&
			!FULL_WIDTH_FORM.test(label) &&
			!label.startsWith('-') &&
			!label.endsWith('-'),
	);
}

function isEmailAddress(value: string): boolean {
	const at = value.lastIndexOf('@');
	if (value.length > 254 || at < 0) return false;
	const local = value.slice(0, at);
	const domain = value.slice(at + 1);
	if (utf8Length(local) > 64 || utf8Length(domain) > 254 || !isDomain(domain)) return false;
	if (local.startsWith('"') && local.endsWith('"')) return QUOTED_LOCAL_PART.test(local.slice(1, -1));
	return local.split('.').every((part) => LOCAL_PART.test(part));
}

/**
 * An email address, cut of surrounding spaces and lower-cased before it is checked: a local part of dot-separated
 * atoms (letters in any script, digits and ``!#$%&'*+-/=?^_`{|}~``) or a quoted string, and a domain of at least two
 * labels whose last is letters only or punycode.
 */
export const emailAddress = () => z.string().trim().toLowerCase().refine(isEmailAddress, 'Must be an email address.');

/** ISO 3166-1 alpha-2 codes, upper case. */
export const COUNTRY_CODES: ReadonlySet<string> = new Set([
	'AD',
	'AE',
	'AF',
	'AG',
	'AI',
	'AL',
	'AM',
	'AO',
	'AQ',
	'AR',
	'AS',
	'AT',
	'AU',
	'AW',
	'AX',
	'AZ',
	'BA',
	'BB',
	'BD',
	'BE',
	'BF',
	'BG',
	'BH',
	'BI',
	'BJ',
	'BL',
	'BM',
	'BN',
	'BO',
	'BQ',
	'BR',
	'BS',
	'BT',
	'BV',
	'BW',
	'BY',
	'BZ',
	'CA',
	'CC',
	'CD',
	'CF',
	'CG',
	'CH',
	'CI',
	'CK',
	'CL',
	'CM',
	'CN',
	'CO',
	'CR',
	'CU',
	'CV',
	'CW',
	'CX',
	'CY',
	'CZ',
	'DE',
	'DJ',
	'DK',
	'DM',
	'DO',
	'DZ',
	'EC',
	'EE',
	'EG',
	'EH',
	'ER',
	'ES',
	'ET',
	'FI',
	'FJ',
	'FK',
	'FM',
	'FO',
	'FR',
	'GA',
	'GB',
	'GD',
	'GE',
	'GF',
	'GG',
	'GH',
	'GI',
	'GL',
	'GM',
	'GN',
	'GP',
	'GQ',
	'GR',
	'GS',
	'GT',
	'GU',
	'GW',
	'GY',
	'HK',
	'HM',
	'HN',
	'HR',
	'HT',
	'HU',
	'ID',
	'IE',
	'IL',
	'IM',
	'IN',
	'IO',
	'IQ',
	'IR',
	'IS',
	'IT',
	'JE',
	'JM',
	'JO',
	'JP',
	'KE',
	'KG',
	'KH',
	'KI',
	'KM',
	'KN',
	'KP',
	'KR',
	'KW',
	'KY',
	'KZ',
	'LA',
	'LB',
	'LC',
	'LI',
	'LK',
	'LR',
	'LS',
	'LT',
	'LU',
	'LV',
	'LY',
	'MA',
	'MC',
	'MD',
	'ME',
	'MF',
	'MG',
	'MH',
	'MK',
	'ML',
	'MM',
	'MN',
	'MO',
	'MP',
	'MQ',
	'MR',
	'MS',
	'MT',
	'MU',
	'MV',
	'MW',
	'MX',
	'MY',
	'MZ',
	'NA',
	'NC',
	'NE',
	'NF',
	'NG',
	'NI',
	'NL',
	'NO',
	'NP',
	'NR',
	'NU',
	'NZ',
	'OM',
	'PA',
	'PE',
	'PF',
	'PG',
	'PH',
	'PK',
	'PL',
	'PM',
	'PN',
	'PR',
	'PS',
	'PT',
	'PW',
	'PY',
	'QA',
	'RE',
	'RO',
	'RS',
	'RU',
	'RW',
	'SA',
	'SB',
	'SC',
	'SD',
	'SE',
	'SG',
	'SH',
	'SI',
	'SJ',
	'SK',
	'SL',
	'SM',
	'SN',
	'SO',
	'SR',
	'SS',
	'ST',
	'SV',
	'SX',
	'SY',
	'SZ',
	'TC',
	'TD',
	'TF',
	'TG',
	'TH',
	'TJ',
	'TK',
	'TL',
	'TM',
	'TN',
	'TO',
	'TR',
	'TT',
	'TV',
	'TW',
	'TZ',
	'UA',
	'UG',
	'UM',
	'US',
	'UY',
	'UZ',
	'VA',
	'VC',
	'VE',
	'VG',
	'VI',
	'VN',
	'VU',
	'WF',
	'WS',
	'YE',
	'YT',
	'ZA',
	'ZM',
	'ZW',
]);

/** An ISO 3166-1 alpha-2 code, upper case. */
export const countryCode = () =>
	z
		.string()
		.regex(/^[A-Z]{2}$/)
		.refine((code) => COUNTRY_CODES.has(code), 'Must be an ISO 3166-1 alpha-2 country code.');
