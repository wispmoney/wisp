const SIGNED = /^[+\-\u2212]?\p{Sc}?\s*([\d.,]+)\s*\p{Sc}?$/u;
const PLAIN = /^(\d{1,12})(?:[.,](\d{1,2}))?$/;
const IN_THOUSANDS = [/^(\d{1,3}(?:,\d{3}){1,3})(?:\.(\d{1,2}))?$/, /^(\d{1,3}(?:\.\d{3}){1,3})(?:,(\d{1,2}))?$/];

/**
 * The amount a transaction search names, without its sign or currency: `2500`, `2,500.00`, `2.500,00`, `€12,5`.
 * Three digits after a separator are thousands, so `1.234` is 1234. Null for any other text.
 */
export function searchedAmount(search: string): string | null {
	const written = SIGNED.exec(search.trim())?.[1];
	if (written === undefined) return null;
	for (const form of [PLAIN, ...IN_THOUSANDS]) {
		const match = form.exec(written);
		if (!match) continue;
		const whole = match[1].replace(/[.,]/g, '');
		return match[2] === undefined ? whole : `${whole}.${match[2]}`;
	}
	return null;
}
