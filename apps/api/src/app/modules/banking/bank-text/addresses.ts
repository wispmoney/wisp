const ASCII_EMAIL_OR_RUN = /\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b|\b[\w.+-]+/gi;
const ANY_EMAIL_OR_RUN = /[\w\p{L}\p{M}][\w\p{L}\p{M}.+-]*(?:@[\w\p{L}\p{M}.-]+\.[\p{L}\p{M}]{2,}(?!\w))?/gu;
export const URL_PATTERN = /\b(?:https?|ftp):\/\/[^\s]+|\bwww\.[^\s]+/gi;

export const mayHoldAddress = (text: string) => /\S@\S/u.test(text) || text.search(URL_PATTERN) >= 0;

const isAscii = (text: string) => !/[\u0080-\uffff]/.test(text);

type Span = {start: number; end: number};

const emailsIn = (text: string, emailOrRun: RegExp) =>
	[...text.matchAll(emailOrRun)]
		.filter(([found]) => found.includes('@'))
		.map(({0: email, index}) => ({email, start: index, end: index + email.length}));

function joined(spans: Span[]) {
	const apart: Span[] = [];
	for (const {start, end} of spans.sort((a, b) => a.start - b.start)) {
		const last = apart.at(-1);
		if (last && start < last.end) last.end = Math.max(last.end, end);
		else apart.push({start, end});
	}
	return apart;
}

export function replaceEmails(text: string, replacement: string) {
	if (!text.includes('@')) return text;
	const inAscii = emailsIn(text, ASCII_EMAIL_OR_RUN);
	const inOtherLetters = isAscii(text) ? [] : emailsIn(text, ANY_EMAIL_OR_RUN).filter(({email}) => !isAscii(email));
	let left = '';
	let from = 0;
	for (const {start, end} of joined([...inAscii, ...inOtherLetters])) {
		left += text.slice(from, start) + replacement;
		from = end;
	}
	return left + text.slice(from);
}
