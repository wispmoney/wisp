import {folded} from '@/utils/text-search';

import type {FinderBank} from './finder-banks';

export type FinderCountry = {code: string; name: string; own: readonly string[]};

type Ready = {
  bank: FinderBank;
  name: string;
  text: string;
  country: string;
  code: string;
};
type Place = {code: string; words: string};
export type FinderList = {banks: readonly Ready[]; places: readonly Place[]};
export type Found = {bank: FinderBank; isListed: boolean};
type Asked = {query: string; country: string | null};

export function toFind(
  banks: readonly FinderBank[],
  countries: readonly FinderCountry[],
): FinderList {
  const byCode = new Map(
    countries.map(({code, name, own}) => [code, folded([name, ...own].join(' '))]),
  );
  const places = [...byCode].map(([code, names]) => ({code, words: ` ${names}`}));
  const ready = banks
    .map((bank) => {
      const country = byCode.get(bank.country ?? '') ?? '';
      return {
        bank,
        name: folded(bank.name.split(' (')[0]!),
        country,
        code: folded(bank.country ?? ''),
        text: folded([bank.name, bank.also, country].join(' ')),
      };
    })
    .sort(
      (left, right) =>
        Number(right.bank.guide !== undefined) - Number(left.bank.guide !== undefined) ||
        order(left.name, right.name) ||
        order(left.country, right.country),
    );
  return {banks: ready, places};
}

const order = (left: string, right: string) => Number(left > right) - Number(left < right);

const isAnyCountry = ({bank}: Ready, country: string) =>
  bank.country === null || bank.country === country;

function closeness({name, country, code}: Ready, query: string) {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (code === query) return 2;
  if (` ${country}`.includes(` ${query}`)) return 3;
  return ` ${name}`.includes(` ${query}`) ? 4 : 5;
}

const hasWord = ({text, code}: Ready, word: string) => text.includes(word) || code === word;

const isWholeWord = ({text}: Ready, word: string) => ` ${text} `.includes(` ${word} `);

function placesOf(one: Ready, words: string[], places: readonly Place[]) {
  if (one.bank.country !== null) return words.every((word) => hasWord(one, word)) ? [] : undefined;
  let named: readonly Place[] | undefined;
  for (const word of words) {
    if (isWholeWord(one, word)) continue;
    const exact = places.filter(({code}) => folded(code) === word);
    if (exact.length === 0 && hasWord(one, word)) continue;
    const meant =
      exact.length > 0 ? exact : places.filter((place) => place.words.includes(` ${word}`));
    named = (named ?? places).filter((place) => meant.includes(place));
    if (named.length === 0) return undefined;
  }
  return named?.map(({code}) => code) ?? [];
}

export function findBanks({banks, places}: FinderList, {query, country}: Asked): Found[] {
  const asked = folded(query.trim());
  const words = asked.split(/\s+/);
  const levels: Found[][] = [[], [], [], [], [], []];
  for (const one of banks) {
    if (country !== null && !isAnyCountry(one, country)) continue;
    const typed = placesOf(one, words, places);
    if (!typed) continue;
    const wanted = country === null ? typed : [country];
    levels[closeness(one, asked)]!.push({
      bank: one.bank,
      isListed: isListedIn(one.bank, wanted),
    });
  }
  return levels.flat();
}

export const isListedIn = ({listed = []}: FinderBank, countries: readonly string[]) =>
  countries.length === 0
    ? listed.length > 0
    : countries.some((country) => listed.includes(country));
