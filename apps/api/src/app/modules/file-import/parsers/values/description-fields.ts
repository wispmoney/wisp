export type DescriptionFields = {
	counterpartyName: string | null;
	counterpartyIban: string | null;
	remittanceInformation: string | null;
	referenceNumber: string | null;
};

export function splitOnKeys(text: string, keys: RegExp, clean: (value: string) => string): Map<string, string> {
	const matches = [...text.matchAll(keys)];
	const values = new Map<string, string>();
	for (const [index, match] of matches.entries()) {
		const key = match[1].toUpperCase();
		const end = matches[index + 1]?.index ?? text.length;
		if (!values.has(key)) values.set(key, clean(text.slice(match.index + match[0].length, end)));
	}
	return values;
}
