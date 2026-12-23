import {accountPart} from './ibans';
import type {RewriteRules} from './rules';
import {Field, StatementFile, lineOf, valueOf} from './statement-file';
import {TextRules, textParts} from './text-parts';

const MIN_WORD_LETTERS = 2;
const MIN_HIDDEN_WORD_LETTERS = 5;
const MIN_NUMBER_DIGITS = 5;

export type PersonalValues = {words: Set<string>; numbers: Set<string>; accounts: Set<string>; money: Set<string>};

export const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const digitsOf = (text: string): string => text.replace(/\D/g, '');
const compact = (text: string) => text.replace(/[^\p{L}\d]/gu, '').toUpperCase();
export const isLong = (digits: string) => digits.replace(/^0+/, '').length >= MIN_NUMBER_DIGITS;

export function personalValues(file: StatementFile, rules: TextRules): PersonalValues {
	const found: PersonalValues = {words: new Set(), numbers: new Set(), accounts: new Set(), money: new Set()};
	const addNumber = (digits: string) => isLong(digits) && found.numbers.add(digits.replace(/^0+/, ''));
	for (const field of file.fields) {
		const value = valueOf(file, field);
		if (field.role === 'money' && isLong(digitsOf(value))) found.money.add(digitsOf(value));
		if (!holdsText(field)) continue;
		const parts = textParts(value, rules);
		for (const {kind, text} of parts) {
			if (kind === 'word' && text.length >= MIN_WORD_LETTERS) found.words.add(fold(text));
			if (kind === 'number') [text, ...text.match(/\d+/g)!].map(digitsOf).forEach(addNumber);
			if (kind === 'iban') {
				found.accounts.add(compact(text));
				addNumber(digitsOf(accountPart(compact(text))));
			}
		}
		if (field.role === 'account' && parts.some(({kind}) => kind === 'number') && isLong(digitsOf(value)))
			found.accounts.add(compact(value));
	}
	return found;
}

export function holdsText({role}: Field): boolean {
	return role === 'text' || role === 'name' || role === 'account';
}

export function isPersonalWord(folded: string, {words}: PersonalValues): boolean {
	return (
		words.has(folded) || [...words].some((word) => word.length >= MIN_HIDDEN_WORD_LETTERS && folded.includes(word))
	);
}

export function holdsPersonalNumber(digits: string, {numbers}: PersonalValues): boolean {
	return [...numbers].some((number) => digits.includes(number));
}

const NUMBER_OR_AMOUNT = /\d(?:[ .,/-]?\d)*/g;
const SEPARATOR_PATTERN = /(?:\\[sDW]|\[[^\]\d]*\])[?*+]?/g;

export function leaksInRules({keep, replace}: Pick<RewriteRules, 'keep' | 'replace'>, file: StatementFile): string[] {
	const runsIn = (text: string) => text.match(NUMBER_OR_AMOUNT) ?? [];
	const originals = [file.text, ...file.fields.map((field) => valueOf(file, field))].flatMap(runsIn);
	const originalDigits = originals.map(digitsOf);
	const originalNumbers = new Set(originals.flatMap(numbersWithin));
	const keptDigits = keep.flatMap(runsIn).map(digitsOf);
	const isOriginal = (run: string, number: string) =>
		run.includes(',') ? originalNumbers.has(number) : originalDigits.some((digits) => digits.includes(number));
	return replace.flatMap((rule, index) => {
		const match = rule.match.replace(SEPARATOR_PATTERN, ' ').replace(/\\(\W)/g, '$1');
		return [match, ...rule.with]
			.flatMap(runsIn)
			.flatMap((run) => numbersWithin(run).filter((number) => isOriginal(run, number)))
			.filter((number) => !keptDigits.some((digits) => digits.includes(number)))
			.map((number) => `a number of the original, ${number.length} digits, in replace rule ${index + 1}`);
	});
}

function numbersWithin(run: string): string[] {
	const groups = run.match(/\d+/g)!;
	return groups
		.flatMap((_, from) => groups.slice(from).map((__, more) => groups.slice(from, from + more + 1).join('')))
		.filter(isLong)
		.map((digits) => digits.replace(/^0+/, ''));
}

export function leaksIn(file: StatementFile, personal: PersonalValues, rules: TextRules): string[] {
	const leaks = new Set<string>();
	for (const field of file.fields) {
		const value = valueOf(file, field);
		const report = (what: string) => leaks.add(`line ${lineOf(file, field)}: ${what}`);
		if (field.role === 'money' && personal.money.has(digitsOf(value))) {
			report(`an amount of the original, ${digitsOf(value).length} digits`);
		}
		if (!holdsText(field)) continue;
		if ([...personal.accounts].some((account) => compact(value).includes(account)))
			report('an account number of the original');
		const parts = textParts(value, rules);
		const words = parts.flatMap(({kind, text}) => (kind === 'word' ? [fold(text)] : []));
		for (const text of [...words, words.join('')]) {
			const word = [...personal.words].find(
				(candidate) =>
					candidate === text || (candidate.length >= MIN_HIDDEN_WORD_LETTERS && text.includes(candidate)),
			);
			if (word) report(`a word of the original, ${word.length} letters starting with “${word[0]}”`);
		}
		for (const {kind, text} of parts) {
			const digits = digitsOf(kind === 'iban' ? accountPart(compact(text)) : text);
			if ((kind === 'number' || kind === 'iban') && holdsPersonalNumber(digits, personal))
				report(`a number of the original, within ${digits.length} digits`);
		}
	}
	return [...leaks];
}
