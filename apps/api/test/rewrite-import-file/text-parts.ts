import {datePattern, readDate} from './dates';
import {findIbans} from './ibans';
import type {RewriteRules} from './rules';

export type TextPart =
	| {kind: 'kept' | 'time' | 'iban' | 'number' | 'word' | 'other'; text: string}
	| {kind: 'date'; text: string; format: string; date: string};

const DATE_FORMATS = ['YYYY-MM-DD', 'DD.MM.YYYY', 'DD-MM-YYYY', 'DD/MM/YYYY', 'DD.MM.YY', 'DD/MM/YY', 'MM/YY'];
const CLOCK_TIME = /(?<![\d:.])(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?![\d:])/;
const TIMES: Record<RewriteRules['textTimes'][number], RegExp> = {
	HHMMSS: /(?<![\d:.])(?:[01]\d|2[0-3])[0-5]\d[0-5]\d(?![\d:.])/,
	'HH.MM.SS': /(?<![\d:.])(?:[01]\d|2[0-3])\.[0-5]\d\.[0-5]\d(?![\d:.])/,
	'HH.MM': /(?<![\d:.])(?:[01]\d|2[0-3])\.[0-5]\d(?![\d:.])/,
};
const NUMBER = /\d(?:[ ./-]?\d)*/;
const WORD = /\p{L}+/u;

type Found = {at: number; part: TextPart};

export type TextRules = Pick<RewriteRules, 'keep' | 'textDates' | 'textTimes'>;

export function textParts(text: string, {keep, textDates, textTimes}: TextRules, near?: string): TextPart[] {
	let parts: TextPart[] = [{kind: 'other', text}];
	const split = (find: (rest: string) => Found | null) => {
		parts = parts.flatMap((part) => (part.kind === 'other' ? splitWith(part.text, find) : [part]));
	};
	split(firstIban);
	for (const phrase of [...keep].sort((left, right) => right.length - left.length)) {
		split((rest) => firstMatch(rest, phrasePattern(phrase), 'kept'));
	}
	for (const format of [...DATE_FORMATS, ...textDates]) split((rest) => firstDate(rest, format, near));
	for (const time of [CLOCK_TIME, ...textTimes.map((form) => TIMES[form])])
		split((rest) => firstMatch(rest, time, 'time'));
	split((rest) => firstMatch(rest, NUMBER, 'number'));
	split((rest) => firstMatch(rest, WORD, 'word'));
	return parts;
}

function splitWith(text: string, find: (rest: string) => Found | null): TextPart[] {
	const parts: TextPart[] = [];
	let rest = text;
	for (let found = find(rest); found; found = find(rest)) {
		if (found.at > 0) parts.push({kind: 'other', text: rest.slice(0, found.at)});
		parts.push(found.part);
		rest = rest.slice(found.at + found.part.text.length);
	}
	return rest ? [...parts, {kind: 'other', text: rest}] : parts;
}

function firstMatch(text: string, pattern: RegExp, kind: 'kept' | 'time' | 'number' | 'word'): Found | null {
	const match = pattern.exec(text);
	return match && {at: match.index, part: {kind, text: match[0]}};
}

function firstIban(text: string): Found | null {
	const [iban] = findIbans(text);
	return iban ? {at: iban.at, part: {kind: 'iban', text: iban.text}} : null;
}

function firstDate(text: string, format: string, near: string | undefined): Found | null {
	const separator = `[${/[^A-Z]/.exec(format)?.[0] ?? '.,/-'}]`;
	const alone = `(?<!\\d|\\d${separator})${datePattern(format)}(?!\\d|${separator}\\d)`;
	for (const match of text.matchAll(new RegExp(alone, 'g'))) {
		const date = readDate(match[0], format, near);
		if (date) return {at: match.index, part: {kind: 'date', text: match[0], format, date}};
	}
	return null;
}

function phrasePattern(phrase: string): RegExp {
	const edge = (character: string) => {
		if (/\p{L}/u.test(character)) return '\\p{L}';
		return /\d/.test(character) ? '\\d' : null;
	};
	const [before, after] = [edge(phrase[0]), edge(phrase.at(-1)!)];
	const literal = phrase.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
	return new RegExp(`${before ? `(?<!${before})` : ''}${literal}${after ? `(?!${after})` : ''}`, 'u');
}
