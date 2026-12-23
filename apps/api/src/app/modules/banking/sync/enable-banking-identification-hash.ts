import {createHash, timingSafeEqual} from 'node:crypto';

const IBAN_CURRENCY_HASH_HEADER = JSON.stringify([
	['account', 'account_id', 'iban'],
	['account', 'currency'],
]);

export function isIbanIdentificationHash(identificationHash: string): boolean {
	const [headerSegment, digestSegment, ...rest] = identificationHash.split('.');
	if (!headerSegment || !digestSegment || rest.length > 0) return false;
	try {
		const header = JSON.stringify(JSON.parse(Buffer.from(headerSegment, 'base64url').toString('utf8')));
		return header === IBAN_CURRENCY_HASH_HEADER;
	} catch {
		return false;
	}
}

// Enable Banking: the account identification hash format is observed, not documented.
export function verifyIbanAgainstIdentificationHash(
	identificationHash: string,
	iban: string,
	currency: string,
): boolean {
	if (!isIbanIdentificationHash(identificationHash)) return false;
	const expectedDigest = Buffer.from(identificationHash.split('.')[1], 'base64url');
	const candidateDigest = createHash('sha256').update(`[\n"${iban}",\n"${currency}"\n]`).digest();
	return expectedDigest.length === candidateDigest.length && timingSafeEqual(expectedDigest, candidateDigest);
}
