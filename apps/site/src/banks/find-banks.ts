import {folded} from '@/utils/text-search';

import type {FinderBank} from './finder-banks';

export type FinderCountry = {code: string; name: string; own: readonly string[]};

type Ready = {
  bank: FinderBank;
  name: string;
  text: string;
  country: string;
  code: string;
  places: string;
};
type Asked = {query: string; country: string | null};

export function toFind(
  banks: readonly FinderBank[],
  countries: readonly FinderCountry[],
): readonly Ready[] {
  const byCode = new Map(
    countries.map(({code, name, own}) => [code, folded([name, ...own].join(' '))]),
  );
  const everywhere = ['', ...byCode.values(), ...[...byCode.keys()].map(folded)].join(' ');
  return banks
    .map((bank) => {
      const country = byCode.get(bank.country ?? '') ?? '';
      return {
        bank,
        name: folded(bank.name.split(' (')[0]!),
        country,
        code: folded(bank.country ?? ''),
        places: bank.country === null ? everywhere : '',
        text: folded([bank.name, bank.also, country].join(' ')),
      };
    })
    .sort(
      (left, right) =>
        Number(right.bank.guide !== undefined) - Number(left.bank.guide !== undefined) ||
        order(left.name, right.name) ||
        order(left.country, right.country),
    );
}

const order = (left: string, right: string) => Number(left > right) - Number(left < right);

const isAnyCountry = ({bank}: Ready, country: string) =>
  bank.country === null || bank.country === country;

function closeness({name, country, code}: Ready, query: string) {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (code === query || ` ${country}`.includes(` ${query}`)) return 2;
  return ` ${name}`.includes(` ${query}`) ? 3 : 4;
}

const hasWord = ({text, code, places}: Ready, word: string) =>
  text.includes(word) || code === word || places.includes(` ${word}`);

export function findBanks(ready: readonly Ready[], {query, country}: Asked): FinderBank[] {
  const asked = folded(query.trim());
  const words = asked.split(/\s+/);
  const levels: FinderBank[][] = [[], [], [], [], []];
  for (const one of ready) {
    if (country !== null && !isAnyCountry(one, country)) continue;
    if (!words.every((word) => hasWord(one, word))) continue;
    levels[closeness(one, asked)]!.push(one.bank);
  }
  return levels.flat();
}
