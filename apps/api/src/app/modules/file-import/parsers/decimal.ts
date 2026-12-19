export const AMOUNT_SCALE = 8;

export type Decimal = {units: bigint; scale: number};

export function parseDecimal(text: string, separator: '.' | ','): Decimal | null {
	const [, sign, whole, fraction = ''] =
		(separator === ',' ? /^([+-]?)(\d{1,15})(?:,(\d{0,8}))?$/ : /^([+-]?)(\d{1,15})(?:\.(\d{1,8}))?$/).exec(text) ??
		[];
	if (whole === undefined) return null;
	const units = BigInt(whole) * 10n ** BigInt(AMOUNT_SCALE) + BigInt(fraction.padEnd(AMOUNT_SCALE, '0'));
	return {units: sign === '-' ? -units : units, scale: fraction.length};
}

/** XLSX: spreadsheets store binary floats written out in full (`195.49999999999997`, `1.0000000001E8`). */
export function parseWorkbookNumber(written: string): Decimal | null {
	const [, sign, whole, fraction = '', exponent = '0'] =
		/^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,3}))?$/.exec(written) ?? [];
	if (whole === undefined || whole + fraction === '') return null;
	const digits = whole + fraction;
	const point = whole.length + Number(exponent);
	const padded = point < 0 ? '0'.repeat(-point) + digits : digits.padEnd(point, '0');
	const pointIndex = Math.max(point, 0);
	const integer = padded.slice(0, pointIndex).replace(/^0+(?=\d)/, '') || '0';
	if (integer.length > 15) return null;
	const withRoundingDigit = BigInt(
		integer + padded.slice(pointIndex, pointIndex + AMOUNT_SCALE + 1).padEnd(AMOUNT_SCALE + 1, '0'),
	);
	const units = (withRoundingDigit + 5n) / 10n;
	return parseDecimal(formatUnits(sign === '-' ? -units : units, AMOUNT_SCALE).replace(/\.?0+$/, ''), '.');
}

export function formatUnits(units: bigint, scale: number): string {
	const negative = units < 0n;
	const absolute = (negative ? -units : units).toString().padStart(AMOUNT_SCALE + 1, '0');
	const whole = absolute.slice(0, -AMOUNT_SCALE);
	const fraction = absolute.slice(-AMOUNT_SCALE, -AMOUNT_SCALE + scale || undefined);
	return `${negative ? '-' : ''}${whole}${scale > 0 ? `.${fraction}` : ''}`;
}

export function amountScale(...decimals: Decimal[]): number {
	return Math.max(2, ...decimals.map(({scale}) => scale));
}
