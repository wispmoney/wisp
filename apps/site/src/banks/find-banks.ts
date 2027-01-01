import {folded} from '@/utils/text-search';

import {type Candidate, closest, joined} from './closest-names';
import {namesInTheirLanguages} from './countries';
import type {FinderBank} from './finder-banks';

export type FinderCountry = {
  code: string;
  name: string;
  own: readonly string[];
  other: readonly string[];
  hasBanks: boolean;
  isOffered: boolean;
};

type Name = {shown: string; whole: string; core: string; joined: readonly string[]};
type Ready = {bank: FinderBank; names: readonly Name[]; text: string};
type Place = {
  country: FinderCountry;
  code: string;
  names: readonly string[];
  abroad: readonly string[];
  text: string;
  textAbroad: string;
};
export type FinderList = {banks: readonly Ready[]; places: readonly Place[]};
export type Found = {bank: FinderBank; isListed: boolean};
type Asked = {query: string; country: string | null};

const BANK_WORDS = new Set(
  'bank banks banking banka bankas banca banche banco bancos banque banques pank'.split(' '),
);
const SHORTEST_COUNTRY = 3;
const SHORTEST_COUNTRY_ABROAD = 4;
const MOST_NAMES = 3;

const wordsOf = (text: string) => folded(text).match(/[\p{L}\p{N}]+/gu) ?? [];

const withoutBankWords = (words: readonly string[]) => {
  const core = words.filter((word) => !BANK_WORDS.has(word));
  return core.length > 0 ? core : words;
};

function nameOf(shown: string): Name {
  const words = wordsOf(shown);
  const whole = words.join(' ');
  const core = withoutBankWords(words).join(' ');
  return {shown, whole, core, joined: [...new Set([joined(whole), joined(core)])]};
}

const order = (left: string, right: string) => Number(left > right) - Number(left < right);

export function toFind(
  banks: readonly FinderBank[],
  countries: readonly FinderCountry[],
): FinderList {
  const abroad = namesInTheirLanguages(countries);
  const phrases = (names: readonly string[]) => names.map((name) => wordsOf(name).join(' '));
  const places = countries.map((country) => {
    const own = phrases([country.name, ...country.own, ...country.other]);
    const others = phrases(abroad.get(country.code)!);
    return {
      country,
      code: country.code.toLowerCase(),
      names: own,
      abroad: others,
      text: ` ${own.join(' ')}`,
      textAbroad: ` ${others.join(' ')}`,
    };
  });
  const nameOfCountry = new Map(countries.map(({code, name}) => [code, name]));
  const placeOf = ({country}: FinderBank) => nameOfCountry.get(country ?? '') ?? '';
  const ready = banks
    .map((bank) => ({
      bank,
      names: [bank.name.split(' (')[0]!, ...(bank.also ?? [])].map(nameOf),
      text: ` ${wordsOf([bank.name, ...(bank.also ?? [])].join(' ')).join(' ')}`,
    }))
    .sort(
      (left, right) =>
        Number(right.bank.guide !== undefined) - Number(left.bank.guide !== undefined) ||
        order(left.names[0]!.whole, right.names[0]!.whole) ||
        order(placeOf(left.bank), placeOf(right.bank)),
    );
  return {banks: ready, places};
}

type Word = {text: string; places: ReadonlySet<string>; isCode: boolean};

function wordIn(places: readonly Place[], text: string): Word {
  const coded = places.filter(({code}) => code === text);
  const named = places.filter(
    (place) =>
      place.text.includes(` ${text}`) ||
      (text.length >= SHORTEST_COUNTRY_ABROAD && place.textAbroad.includes(` ${text}`)),
  );
  const meant = coded.length > 0 ? coded : named;
  return {
    text,
    places: new Set(meant.map(({country}) => country.code)),
    isCode: coded.length > 0,
  };
}

const startsName = ({names}: Ready, start: string) =>
  names.some(({whole}) => whole.startsWith(start));

function hasWord(one: Ready, {text, isCode}: Word, isAlone: boolean) {
  return isAlone && isCode ? startsName(one, text) : one.text.includes(` ${text}`);
}

function countriesBeside(one: Ready, words: readonly Word[]) {
  let named: string[] | undefined;
  for (const word of words) {
    if (`${one.text} `.includes(` ${word.text} `)) continue;
    const mayBeName = !word.isCode || words.length === 1;
    if (mayBeName && hasWord(one, word, words.length === 1)) continue;
    named = (named ?? [...word.places]).filter((code) => word.places.has(code));
    if (named.length === 0) return undefined;
  }
  return named ?? [];
}

type Query = {whole: string; core: string; words: readonly Word[]};

const RANKS = [
  'same name',
  'same name without bank words',
  'country code',
  'name begins with the words',
  'name begins with the letters',
  'country name',
  'word elsewhere',
] as const;
type Rank = (typeof RANKS)[number];

function rankOf({names, bank}: Ready, {whole, core, words}: Query): Rank {
  const some = (isCloser: (name: Name) => boolean) => names.some(isCloser);
  const isNamed = (word: Word) => word.places.has(bank.country ?? '');
  if (some((name) => name.whole === whole)) return 'same name';
  if (some((name) => name.core === core)) return 'same name without bank words';
  if (words.some((word) => word.isCode && isNamed(word))) return 'country code';
  if (some((name) => `${name.whole} `.startsWith(`${whole} `))) return 'name begins with the words';
  if (some((name) => name.core.startsWith(core))) return 'name begins with the letters';
  return words.some(isNamed) ? 'country name' : 'word elsewhere';
}

export const isListedIn = ({listed = []}: FinderBank, countries: readonly string[]) =>
  countries.length === 0
    ? listed.length > 0
    : countries.some((country) => listed.includes(country));

function search({banks, places}: FinderList, typed: readonly string[], country: string | null) {
  const required = withoutBankWords(typed);
  const words = required.map((text) => wordIn(places, text));
  const query = {whole: typed.join(' '), core: required.join(' '), words};
  const withBanks = new Set(
    places.flatMap(({country: {code, hasBanks}}) => (hasBanks ? code : [])),
  );
  const isAlone = words.length === 1;
  const ranks = new Map(RANKS.map((rank): [Rank, Found[]] => [rank, []]));
  for (const one of banks) {
    const isEverywhere = one.bank.country === null;
    if (country !== null && !isEverywhere && one.bank.country !== country) continue;
    let named: readonly string[] = [];
    if (isEverywhere) {
      const beside = countriesBeside(one, words);
      if (!beside) continue;
      if (country !== null && beside.length > 0 && !beside.includes(country)) continue;
      named = country === null ? beside : [country];
      const isNamed = words.some((word) => hasWord(one, word, isAlone));
      if (!isNamed && named.length > 0 && !named.some((code) => withBanks.has(code))) continue;
    } else if (
      !words.every((word) => word.places.has(one.bank.country!) || hasWord(one, word, isAlone))
    )
      continue;
    ranks.get(rankOf(one, query))!.push({
      bank: one.bank,
      isListed: isListedIn(one.bank, country === null ? named : [country]),
    });
  }
  return [...ranks.values()].flat();
}

const startsBankWord = (start: string) => [...BANK_WORDS].some((word) => word.startsWith(start));

export function findBanks(list: FinderList, {query, country}: Asked): Found[] {
  const typed = wordsOf(query);
  if (typed.length === 0 && country === null) return [];
  const found = search(list, typed, country);
  const last = typed.at(-1);
  if (found.length > 0 || typed.length < 2 || !startsBankWord(last!)) return found;
  return search(list, typed.slice(0, -1), country);
}

const begins = (phrases: readonly string[], start: string, shortest: number) =>
  start.length >= shortest && phrases.some((phrase) => phrase.startsWith(start));

const placesStarting = (places: readonly Place[], start: string) =>
  places.filter(
    ({names, abroad}) =>
      begins(names, start, SHORTEST_COUNTRY) || begins(abroad, start, SHORTEST_COUNTRY_ABROAD),
  );

function codeBesideBank({banks, places}: FinderList, typed: readonly string[]) {
  const words = withoutBankWords(typed);
  const codes = new Set(places.map(({code}) => code));
  const inName = (text: string, word: string) =>
    codes.has(word) ? `${text} `.includes(` ${word} `) : text.includes(` ${word}`);
  const nameABank = (some: readonly string[]) =>
    banks.some(({text}) => some.every((word) => inName(text, word)));
  if (nameABank(words)) return undefined;
  return places.find(({code}) => {
    const others = words.filter((word) => word !== code);
    return others.length > 0 && others.length < words.length && nameABank(others);
  });
}

export function countryWithoutBanks(
  {banks, places}: FinderList,
  {query, country}: Asked,
): FinderCountry | undefined {
  const asked = wordsOf(query).join(' ');
  const lengthNamed = ({names, abroad}: Place) =>
    Math.max(
      0,
      ...[...names, ...abroad]
        .filter((name) => ` ${asked} `.includes(` ${name} `))
        .map(({length}) => length),
    );
  const [longest] = places
    .map((place) => ({place, length: lengthNamed(place)}))
    .filter(({length}) => length > 0)
    .sort((left, right) => right.length - left.length);
  const starting = placesStarting(places, asked);
  const coded = codeBesideBank({banks, places}, wordsOf(query));
  const named =
    places.find(({code}) => code === asked) ??
    coded ??
    longest?.place ??
    (starting.length === 1 ? starting[0] : undefined) ??
    places.find((place) => place.country.code === country);
  return named && !named.country.hasBanks ? named.country : undefined;
}

export function closeNames({banks, places}: FinderList, {query, country}: Asked): string[] {
  const words = wordsOf(query);
  const asked = words.join(' ');
  if (country === null) {
    const starting = placesStarting(places, asked);
    if (starting.length > 1)
      return starting.slice(0, MOST_NAMES).map((place) => place.country.name);
  }
  const names = new Map<string, Candidate>();
  for (const {bank, names: own} of banks)
    if (country === null || bank.country === null || bank.country === country)
      for (const {shown, whole, joined: forms} of own)
        if (!names.has(whole)) names.set(whole, {shown, forms});
  if (country === null)
    for (const place of places.filter((one) => one.country.isOffered)) {
      const shown = place.country.name;
      names.set(shown, {shown, forms: [...place.names, ...place.abroad].map(joined)});
    }
  return closest([asked, withoutBankWords(words).join(' ')], [...names.values()], MOST_NAMES);
}
