import {createHash} from 'node:crypto';

import {accountPart, belgianCheckHolds, inventIban} from './ibans';
import {AWKWARD_WORDS, NAME_WORDS} from './name-words';
import {PersonalValues, digitsOf, fold, holdsPersonalNumber, isPersonalWord} from './personal-values';
import type {RewriteRules} from './rules';
import type {Field} from './statement-file';

const DAYS_IN_WEEK = 7;
const [MIN_WEEKS_BACK, MAX_WEEKS_BACK] = [6, 30];
const MIN_UNIQUE_DIGITS = 3;
const MIN_ACCOUNT_DIGITS = 8;
const BELGIAN_DIGITS = 12;
const MAX_ATTEMPTS = 10_000;
const MIN_CUT_WORD = 4;
const AWKWARD_EVERY = 3;
const CONSONANTS = 'bdfgklmnprstvw';
const VOWELS = 'aeiou';

type WordPlace = Pick<Field, 'role' | 'isCode'>;

export class Inventor {
	private draws = 0;
	private awkwardChances = 0;
	private readonly words = new Map<string, string>();
	private readonly numbers = new Map<string, string>();
	private readonly times = new Map<string, string>();
	private readonly ibans = new Map<string, string>();
	readonly dayShift: number;

	constructor(
		private readonly seed: string,
		private readonly language: RewriteRules['language'],
		private readonly personal: PersonalValues,
	) {
		this.dayShift = -DAYS_IN_WEEK * (MIN_WEEKS_BACK + this.below(MAX_WEEKS_BACK - MIN_WEEKS_BACK + 1));
	}

	time(text: string): string {
		return remembered(this.times, text, () =>
			firstThat(
				(time) => time !== text,
				() => this.newTime(text),
			),
		);
	}

	newTime(form: string): string {
		return form.replace(/\d\d/g, (_, index: number) => String(this.below(index === 0 ? 24 : 60)).padStart(2, '0'));
	}

	money(text: string, everyDigitWritten: boolean): string {
		const lastDigit = /[1-9]\D*$/.exec(text)?.index;
		if (!/[1-9]/.test(text)) return text;
		return firstThat(
			(invented) => invented !== text && !this.personal.money.has(digitsOf(invented)),
			() =>
				this.digits(text).replace(/\d/g, (digit, index: number) =>
					!everyDigitWritten && index === lastDigit && digit === '0' ? String(1 + this.below(9)) : digit,
				),
		);
	}

	number(text: string): string {
		return text.replace(/[^ ]+/g, (group) => this.numberGroup(group));
	}

	private numberGroup(text: string): string {
		const digits = digitsOf(text);
		const invented = remembered(this.numbers, digits, () => this.newNumber(digits));
		let index = 0;
		return text.replace(/\d/g, () => invented[index++]);
	}

	iban(text: string): string {
		const original = text.replaceAll(' ', '');
		const invented = remembered(this.ibans, original, () => {
			const iban = firstThat(
				(candidate) => !holdsPersonalNumber(digitsOf(accountPart(candidate)), this.personal),
				() => inventIban(original, (digits) => this.digits(digits)),
			);
			const [oldAccount, newAccount] = [original, iban].map((value) => digitsOf(accountPart(value)));
			this.numbers.set(oldAccount, newAccount);
			this.numbers.set(withoutZeros(oldAccount), withoutZeros(newAccount));
			return iban;
		});
		let index = 0;
		return text.replace(/[A-Z0-9]/g, () => invented[index++]);
	}

	word(text: string, place: WordPlace): string {
		const original = fold(text);
		const invented = remembered(this.words, original, () => this.newWord(text, place));
		return [...text]
			.map((character, index) => {
				if (character > '\x7f') return character;
				return character === character.toUpperCase() ? invented[index].toUpperCase() : invented[index];
			})
			.join('');
	}

	filled(template: string): string {
		return template.replace(/#+/g, (places) => this.newNumber('9'.repeat(places.length)));
	}

	private newNumber(digits: string): string {
		const unique = withoutZeros(digits).length >= MIN_UNIQUE_DIGITS;
		const account = [...this.numbers.keys()].find(
			(known) => known.length >= MIN_ACCOUNT_DIGITS && digits.includes(known),
		);
		const isBelgian = digits.length === BELGIAN_DIGITS && belgianCheckHolds(digits);
		return firstThat(
			(invented) =>
				(!isBelgian || belgianCheckHolds(invented)) &&
				(invented !== digits || !/[1-9]/.test(digits)) &&
				(!unique || ![...this.numbers.values()].includes(invented)) &&
				!holdsPersonalNumber(invented, this.personal),
			() =>
				account
					? digits
							.split(account)
							.map((rest) => this.digits(rest))
							.join(this.numbers.get(account))
					: this.digits(digits),
		);
	}

	private digits(text: string): string {
		let leading = true;
		return text.replace(/\d/g, (digit) => {
			if (leading && digit === '0') return digit;
			const invented = leading ? 1 + this.below(9) : this.below(10);
			leading = false;
			return String(invented);
		});
	}

	private newWord(text: string, {role, isCode}: WordPlace): string {
		const whole = [...this.words.keys()].find(
			(known) => text.length >= MIN_CUT_WORD && known.startsWith(fold(text)),
		);
		const cut = whole && this.words.get(whole)!.slice(0, text.length);
		if (cut && !isPersonalWord(cut, this.personal)) return cut;
		const fits = (word: string) =>
			word.length === text.length &&
			!isPersonalWord(fold(withAccentsOf(text, word)), this.personal) &&
			(word.length < MIN_UNIQUE_DIGITS || ![...this.words.values()].includes(word));
		const awkward = AWKWARD_WORDS.filter(fits);
		if (role === 'name' && awkward.length > 0 && this.awkwardChances++ % AWKWARD_EVERY === 0)
			return this.oneOf(awkward);
		const known = isCode ? [] : NAME_WORDS[this.language].filter(fits);
		const accented = known.filter((word) => word === fold(withAccentsOf(text, word)));
		if (known.length > 0) return this.oneOf(accented.length > 0 ? accented : known);
		return firstThat(fits, () =>
			[...text].map((_, index) => this.oneOf(index % 2 === 0 ? CONSONANTS : VOWELS)).join(''),
		);
	}

	private oneOf(choices: string | readonly string[]): string {
		return choices[this.below(choices.length)];
	}

	private below(limit: number): number {
		return createHash('sha256').update(`${this.seed}:${this.draws++}`).digest().readUIntBE(0, 6) % limit;
	}
}

const withoutZeros = (digits: string) => digits.replace(/^0+/, '');

function firstThat(accepts: (candidate: string) => boolean, invent: () => string): string {
	for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
		const candidate = invent();
		if (accepts(candidate)) return candidate;
	}
	throw new Error('No new value is left that the original does not hold: add words or a rule');
}

function remembered(known: Map<string, string>, original: string, invent: () => string): string {
	if (!known.has(original)) known.set(original, invent());
	return known.get(original)!;
}

function withAccentsOf(original: string, word: string): string {
	return [...original].map((character, index) => (character > '\x7f' ? character : word[index])).join('');
}
