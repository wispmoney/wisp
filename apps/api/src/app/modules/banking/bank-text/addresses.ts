const DELIMITERS = String.raw`"'\x60«»“”„‘’‚‹›()\[\]{}<>,;:/|*@`;
const DELIMITER = `[${DELIMITERS}]`;
const WORD_CHARACTER = String.raw`[^\s${DELIMITERS}]`;
const WHOLE_WORD = `(?<!${WORD_CHARACTER})${WORD_CHARACTER}+`;
const DOMAIN_LABEL = String.raw`[\p{L}\p{M}\p{N}_-]+`;
const DOMAIN = String.raw`${DOMAIN_LABEL}(?:\.${DOMAIN_LABEL})*\.(?:xn--[a-z0-9-]+|[\p{L}\p{M}]{2,})`;

export const EMAIL_PATTERN = new RegExp(
	String.raw`(?:${WHOLE_WORD}${DELIMITER}*|(?<!${DELIMITER})${DELIMITER}+|(?<=\S))@${DOMAIN}`,
	'giu',
);
export const URL_PATTERN = /\b(?:https?|ftp):\/\/[^\s]+|\bwww\.[^\s]+/gi;

export const mayHoldAddress = (text: string) => /\S@\S/u.test(text) || text.search(URL_PATTERN) >= 0;
