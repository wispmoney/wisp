const DELIMITERS = String.raw`\s"'\x60«»“”„‘’‚‹›()\[\]{}<>,;:/|*@`;
const DOMAIN_LABEL = String.raw`[\p{L}\p{M}\p{N}_-]+`;

export const EMAIL_PATTERN = new RegExp(
	String.raw`(?<![^${DELIMITERS}])[^${DELIMITERS}]+@${DOMAIN_LABEL}(?:\.${DOMAIN_LABEL})*\.(?:xn--[a-z0-9-]+|[\p{L}\p{M}]{2,})`,
	'giu',
);
export const URL_PATTERN = /\b(?:https?|ftp):\/\/[^\s]+|\bwww\.[^\s]+/gi;

export const mayHoldAddress = (text: string) => /\S@\S/u.test(text) || text.search(URL_PATTERN) >= 0;
