import {areAmountsHidden} from './hidden-amounts';

const IBAN_START = /(?<![A-Z\d])[A-Z]{2}\d{2}(?:[\s.-]?[A-Z\d]){11,30}/gi;
const SHORTEST_IBAN = 15;
const DIGITS = /\d(?:[\s.-]?\d){6,}/g;
const DAY = String.raw`\d{1,2}[\s.-]\d{1,2}[\s.-](?:19|20)\d{2}`;
const YEAR_FIRST = String.raw`(?:19|20)\d{2}(?:[\s.-]\d{1,2}){0,2}`;
const DATES = new RegExp(`^(?:${DAY}|${YEAR_FIRST})(?:[\\s.-](?:${DAY}|${YEAR_FIRST}))*$`);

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
  for (let end = candidate.length; end >= SHORTEST_IBAN; end--) {
    const isWhole = !/^[A-Z\d]/i.test(candidate.slice(end));
    if (isWhole && isIban(candidate.slice(0, end))) return candidate.slice(0, end);
  }
  return null;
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
  return shown + text.slice(at);
}

export const realText = <Text extends string | null | undefined>(text: Text) => text;

export const withoutIbans = (text: string) => (areAmountsHidden() ? maskIbans(text) : text);

export const withoutAccountNumbers = (text: string) =>
  areAmountsHidden()
    ? withoutIbans(text).replace(DIGITS, (run) => (DATES.test(run) ? run : endOfNumber(run)))
    : text;
