import {digitsOf} from './personal-values';

const SCALE = 5;
const CENTS = 2;

export type MoneyStyle = {decimal: '.' | ','; thousands: string | null; fixed: boolean; plus: boolean};

const NUMBER = /\d[\d.,]*/;

export function moneyStyle(texts: readonly string[], decimal: '.' | ','): MoneyStyle {
	const numbers = texts.flatMap((text) => NUMBER.exec(text)?.[0] ?? []);
	const other = decimal === ',' ? '.' : ',';
	return {
		decimal,
		thousands: numbers.some((number) => number.includes(other)) ? other : null,
		fixed: numbers.every((number) => number.split(decimal)[1]?.length === CENTS),
		plus: texts.some((text) => text.trim().startsWith('+')),
	};
}

export function readMoney(text: string, decimal: '.' | ','): bigint {
	const [whole, fraction = ''] = NUMBER.exec(text)?.[0].split(decimal) ?? [];
	if (whole === undefined || fraction.length > SCALE) throw new Error('An amount has a form the tool does not write');
	const units = BigInt(digitsOf(whole) + fraction.padEnd(SCALE, '0'));
	return text.includes('-') ? -units : units;
}

export function writeMoney(units: bigint, original: string, style: MoneyStyle, signed: boolean): string {
	if (units === 0n && !/[1-9]/.test(original)) return original;
	const [whole, fraction] = plainAmount(units < 0n ? -units : units).split('.');
	const [writtenWhole] = NUMBER.exec(original)![0].split(style.decimal);
	const padded = /^0\d/.test(writtenWhole) ? whole.padStart(writtenWhole.length, '0') : whole;
	const grouped = style.thousands ? padded.replace(/\B(?=(\d{3})+$)/g, style.thousands) : padded;
	const decimals = style.fixed ? fraction : fraction.replace(/0+$/, '');
	const trailingMark = NUMBER.exec(original)![0].endsWith(style.decimal);
	const number = grouped + (decimals || trailingMark ? style.decimal : '') + decimals;
	const plus = style.plus && /[+-]/.test(original) ? '+' : '';
	const sign = units < 0n ? '-' : plus;
	return original.replace(/[+-]?\d[\d.,]*/, () => (signed ? sign : '') + number);
}

export function plainAmount(units: bigint): string {
	const digits = (units < 0n ? -units : units).toString().padStart(SCALE + 1, '0');
	return `${units < 0n ? '-' : ''}${digits.slice(0, -SCALE)}.${digits.slice(-SCALE).replace(/0{1,3}$/, '')}`;
}
