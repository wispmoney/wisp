type AccountShape = {length: number; bankCode: number; digitsOnly?: true; valid?: (bban: string) => boolean};

const FRENCH_LETTERS = '12345678912345678923456789';

const SHAPES: Record<string, AccountShape> = {
	AT: {length: 20, bankCode: 5, digitsOnly: true},
	BE: {length: 16, bankCode: 3, valid: belgianCheckHolds},
	CH: {length: 21, bankCode: 5},
	DE: {length: 22, bankCode: 8, digitsOnly: true},
	FI: {length: 18, bankCode: 3, digitsOnly: true},
	FR: {length: 27, bankCode: 10, valid: frenchKeyHolds},
	GB: {length: 22, bankCode: 10},
	LU: {length: 20, bankCode: 3},
	NL: {length: 18, bankCode: 4, valid: dutchElevenTestHolds},
	SE: {length: 24, bankCode: 3},
};

const remainder = (digits: string) => Number(BigInt(digits) % 97n);
const checkDigits = (country: string, bban: string) =>
	98 - remainder(`${bban}${country}00`.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55)));

export const accountPart = (iban: string): string => iban.slice(4 + shapeOf(iban).bankCode);

export function findIbans(text: string): {at: number; text: string}[] {
	const found: {at: number; text: string}[] = [];
	for (const {index} of text.matchAll(/(?<![A-Z0-9])[A-Z]{2}\d{2} ?(?=[A-Z0-9])/g)) {
		const {length, digitsOnly} = SHAPES[text.slice(index, index + 2)] ?? {};
		const character = digitsOnly ? '\\d' : '[A-Z0-9]';
		const written = length
			? new RegExp(`^[A-Z]{2}\\d{2}(?: ?${character}){${length - 4}}(?![A-Za-z0-9])`).exec(text.slice(index))?.[0]
			: /^[A-Z0-9]{15,34}(?![A-Za-z0-9])/.exec(text.slice(index))?.[0];
		if (written && (length || isValid(written))) found.push({at: index, text: written});
	}
	return found;
}

export function inventIban(iban: string, inventDigits: (digits: string) => string): string {
	const {bankCode, valid} = shapeOf(iban);
	const country = iban.slice(0, 2);
	for (;;) {
		const bban = iban.slice(4, 4 + bankCode) + accountPart(iban).replace(/\d+/g, inventDigits);
		if (!valid || valid(bban)) return `${country}${String(checkDigits(country, bban)).padStart(2, '0')}${bban}`;
	}
}

function isValid(iban: string): boolean {
	return checkDigits(iban.slice(0, 2), iban.slice(4)) === Number(iban.slice(2, 4));
}

function shapeOf(iban: string): AccountShape {
	const shape = SHAPES[iban.slice(0, 2)];
	if (!shape) throw new Error(`Add the account shape of ${iban.slice(0, 2)} to ibans.ts`);
	return shape;
}

export function belgianCheckHolds(digits: string): boolean {
	return (Number(digits.slice(0, -2)) % 97 || 97) === Number(digits.slice(-2));
}

function dutchElevenTestHolds(bban: string): boolean {
	return [...bban.slice(4)].reduce((sum, digit, index) => sum + Number(digit) * (10 - index), 0) % 11 === 0;
}

function frenchKeyHolds(bban: string): boolean {
	const digits = bban.replace(/[A-Z]/g, (letter) => FRENCH_LETTERS[letter.charCodeAt(0) - 65]);
	const [bank, branch, account, key] = [
		digits.slice(0, 5),
		digits.slice(5, 10),
		digits.slice(10, 21),
		digits.slice(21),
	];
	return (89 * Number(bank) + 15 * Number(branch) + 3 * Number(account) + Number(key)) % 97 === 0;
}
