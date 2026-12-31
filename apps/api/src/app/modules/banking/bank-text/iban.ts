const IBAN_SHAPE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

export function isValidIban(value: string): boolean {
	if (!IBAN_SHAPE.test(value)) return false;
	return ibanRemainder(value.slice(4) + value.slice(0, 4)) === 1;
}

// ISO 13616: the check reads letters as their base-36 values (A = 10) and takes the number modulo 97.
export function ibanRemainder(characters: string): number {
	let remainder = 0;
	for (const character of characters) {
		const digits = Number.parseInt(character, 36).toString();
		for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
	}
	return remainder;
}

export function normalizeIban(value: string | null | undefined): string | null {
	const iban = value?.replace(/\s+/g, '').toUpperCase();
	return iban && isValidIban(iban) ? iban : null;
}

export function maskedIban(iban: string | null): string | null {
	const number = iban?.replace(/\s+/g, '').toUpperCase();
	return number ? `${number.slice(0, 2)}** **** **** ${number.slice(-4)}` : null;
}
