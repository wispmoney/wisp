import {areAmountsHidden} from './hidden-amounts';

const APART = String.raw`[\s.-]{1,6}`;
const IBAN_START = new RegExp(
  String.raw`(?<![A-Z\d])[A-Z]{2}\d{2}(?:(?:${APART})?[A-Z\d]){11,30}`,
  'gi',
);
const CUT_IBAN = new RegExp(
  String.raw`(?<![A-Z\d])[A-Z]{2}\d{2}(?:(?:${APART})?[A-Z\d]){0,30}(?:${APART})?…$`,
  'i',
);
const SHORTEST_IBAN = 15;
const DIGITS = new RegExp(String.raw`\d(?:(?:${APART})?\d){6,}`, 'g');
const DAY = String.raw`\d{1,2}${APART}\d{1,2}${APART}(?:19|20)\d{2}`;
const YEAR_FIRST = String.raw`(?:19|20)\d{2}(?:${APART}\d{1,2}){0,2}`;
const DATES = new RegExp(`^(?:${DAY}|${YEAR_FIRST})(?:${APART}(?:${DAY}|${YEAR_FIRST}))*$`);

const compact = (text: string) => text.replace(/[^\dA-Z]/gi, '').toUpperCase();

export const endOfNumber = (number: string) => `••${compact(number).slice(-4)}`;

function isIban(text: string) {
  const number = compact(text);
  if (number.length < SHORTEST_IBAN) return false;
  let rest = 0;
  for (const character of number.slice(4) + number.slice(0, 4))
    for (const digit of String(parseInt(character, 36))) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}

function ibanIn(candidate: string) {
  const ends = [...candidate.matchAll(/[A-Z\d](?![A-Z\d])/gi)].map(({index}) => index + 1);
  const end = ends.reverse().find((at) => isIban(candidate.slice(0, at)));
  return end === undefined ? null : candidate.slice(0, end);
}

function maskIbans(text: string) {
  let shown = '';
  let at = 0;
  const start = new RegExp(IBAN_START);
  for (let found = start.exec(text); found; found = start.exec(text)) {
    const number = ibanIn(found[0]);
    start.lastIndex = found.index + (number?.length ?? 1);
    if (!number) continue;
    shown += text.slice(at, found.index) + endOfNumber(number);
    at = start.lastIndex;
  }
  return shown + text.slice(at).replace(CUT_IBAN, '••…');
}

export const realText = <Text extends string | null | undefined>(text: Text) => text;

export const withoutIbans = (text: string) => (areAmountsHidden() ? maskIbans(text) : text);

const FILE_ENDING_OR_DIGITS = /(\.[a-z]{2,4}\d{0,3})$|\p{Nd}+/giu;

export const shownFileName = (name: string) =>
  areAmountsHidden()
    ? name.replace(FILE_ENDING_OR_DIGITS, (_, ending?: string) => ending ?? '••')
    : name;

export const withoutAccountNumbers = (text: string) =>
  areAmountsHidden()
    ? withoutIbans(text).replace(DIGITS, (run) => (DATES.test(run) ? run : endOfNumber(run)))
    : text;
