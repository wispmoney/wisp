import {REPORTING_CURRENCIES} from './reporting-currency.js';

const AROUND_A_NUMBER = /^(\D*)(\d(?:.*\d)?)(\D*)$/su;
const SIGN = /[+\-\u2212]/;
const SYMBOL = /^[A-Z]{0,2}\p{Sc}[A-Z]{0,2}$/u;
const WORDS = new Set(['kr', 'kr.', 'zł', 'Kč', 'Ft']);
const CODES = new Set(REPORTING_CURRENCIES);
const NUMBER_FORMS = [
	/^(\d{1,12})(?:[.,](\d{1,2}))?$/,
	/^([1-9]\d{0,2}(?:,\d{3}){1,3})(?:\.(\d{1,2}))?$/,
	/^([1-9]\d{0,2}(?:\.\d{3}){1,3})(?:,(\d{1,2}))?$/,
	/^([1-9]\d{0,2}(?:(?:\s\d{3}){1,3}|(?:['\u2019]\d{3}){1,3}))(?:[.,](\d{1,2}))?$/,
];

/**
 * The amount a transaction search names, without its sign or currency, in the ways browsers print one: `2500`,
 * `2,500.00`, `€ -2.500,00`, `−2 500,00 kr`, `CHF 2'500.00`. A currency is a symbol, the short word a country writes
 * for its own, or a code in capitals. Three digits after a separator are thousands, so `1.234` is 1234. Null for any
 * other text.
 */
export function searchedAmount(search: string): string | null {
	const [, before, number, after] = AROUND_A_NUMBER.exec(search.trim()) ?? [];
	if (before === undefined || number === undefined || after === undefined) return null;
	if (![before.replace(SIGN, ''), after].every(isCurrencyOrNothing)) return null;
	for (const form of NUMBER_FORMS) {
		const [, grouped, cents] = form.exec(number) ?? [];
		if (grouped === undefined) continue;
		const whole = grouped.replace(/\D/g, '');
		return cents === undefined ? whole : `${whole}.${cents}`;
	}
	return null;
}

function isCurrencyOrNothing(text: string): boolean {
	const name = text.trim();
	return name === '' || SYMBOL.test(name) || WORDS.has(name) || CODES.has(name);
}
