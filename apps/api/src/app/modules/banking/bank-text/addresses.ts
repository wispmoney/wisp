const LETTER = String.raw`\w\p{L}\p{M}`;
const EDGE = String.raw`(?:\b|(?<![${LETTER}])(?=[${LETTER}])|(?<=[${LETTER}])(?![${LETTER}]))`;
const AFTER_ASCII_NAME = String.raw`(?<=\b[\w.+-]+)`;
const ASCII_DOMAIN = String.raw`[\w.-]+\.[a-z]{2,}(?!\w)`;
const WHOLLY_ASCII = String.raw`(?![${LETTER}.-]*[^\P{L}a-z])`;
const DOMAIN = String.raw`[${LETTER}.-]+\.[\p{L}\p{M}]{2,}(?!\w|[${LETTER}.+-]*@)`;

export const EMAIL_PATTERN = new RegExp(
	String.raw`${EDGE}[${LETTER}.+-]+(?:${AFTER_ASCII_NAME}@${WHOLLY_ASCII}${ASCII_DOMAIN}|@${DOMAIN}|${AFTER_ASCII_NAME}@${ASCII_DOMAIN})`,
	'giu',
);
export const URL_PATTERN = /\b(?:https?|ftp):\/\/[^\s]+|\bwww\.[^\s]+/gi;

export const mayHoldAddress = (text: string) => /\S@\S/u.test(text) || text.search(URL_PATTERN) >= 0;
