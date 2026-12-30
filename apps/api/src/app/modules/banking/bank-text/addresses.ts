const DELIMITERS = String.raw`"'\x60«»“”„‘’‚‹›()\[\]{}<>,;:/|*@`;
const DELIMITER = `[${DELIMITERS}]`;
const WORD_CHARACTER = String.raw`[^\s${DELIMITERS}]`;
const WHOLE_WORD = `(?<!${WORD_CHARACTER})${WORD_CHARACTER}+`;
const DOMAIN = String.raw`[\p{L}\p{M}\p{N}._-]+\.(?:xn--[a-z0-9-]+|[\p{L}\p{M}]{2,})`;
const GLUED_ADDRESSES = String.raw`(?:${WORD_CHARACTER}*${DELIMITER}*@${DOMAIN}\S*)?`;

const EMAIL_PATTERN = new RegExp(
	String.raw`(?:${WHOLE_WORD}${DELIMITER}*|(?<!${DELIMITER})${DELIMITER}+|(?<=\S))@${DOMAIN}${GLUED_ADDRESSES}`,
	'giu',
);
const URL_PATTERN = /\b(?:https?|ftp):\/\/[^\s]+|\bwww\.[^\s]+/gi;
const EMAIL_DOMAIN_OR_BARE_WEB_ADDRESS_PATTERN =
	/((?<=\w)@(?:[a-z0-9-]+\.)+[a-z]{2,})|\b(?<!\b[a-z0-9-]+?\.?)((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/?#][^\s]*)?/gi;
const MAX_DOMAIN_LENGTH = 253;
const REMOVED_DOMAIN = 'example.invalid';
const REMOVED_EMAIL_ADDRESS = `x@${REMOVED_DOMAIN}`;

export const mayHoldAddress = (text: string) => /\S@\S/u.test(text) || text.search(URL_PATTERN) >= 0;

export function withoutAddresses(
	text: string,
	{removed, keepHosts = true}: {removed: string; keepHosts?: boolean},
): string {
	return text
		.replace(URL_PATTERN, (url: string, offset: number) => {
			if (/\S@[\w.-]*$/.test(text.slice(Math.max(0, offset - MAX_DOMAIN_LENGTH), offset))) return REMOVED_DOMAIN;
			const host = hostOf(url);
			if (!host && url.includes('@')) return REMOVED_EMAIL_ADDRESS;
			return host && keepHosts ? host : removed;
		})
		.replace(EMAIL_DOMAIN_OR_BARE_WEB_ADDRESS_PATTERN, '$1$2')
		.replace(EMAIL_PATTERN, removed);
}

function hostOf(address: string): string | null {
	const candidate = address.replace(/[),.;!?]+$/, '');
	try {
		const url = new URL(/^www\./i.test(candidate) ? `https://${candidate}` : candidate);
		if (url.username || url.password) return null;
		return url.hostname
			.toLowerCase()
			.replace(/^www\./, '')
			.replace(/\.$/, '');
	} catch {
		return null;
	}
}
