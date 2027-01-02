import {folded} from '../../../web/src/utils/text-search.ts';

const LEFT_OUT = 'GB';
const COMPANY_WORDS = /\b(bank|group|ag|se|sa|nv|spa|plc|ab|asa|gmbh)\b/g;

export const isLeftOut = (country: string | null) => country === LEFT_OUT;

const wordsOf = (name: string) => name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function bareName(name: string) {
  const whole = folded(name).replaceAll('.', '');
  return wordsOf(whole.replace(COMPANY_WORDS, ' ')) || wordsOf(whole);
}

export const isSameName = (left: string, right: string) =>
  left === right || bareName(left) === bareName(right);

export const startsWithName = (name: string, start: string) =>
  folded(name).startsWith(folded(start)) && !/^[\p{L}\p{N}]/u.test(name.slice(start.length));
