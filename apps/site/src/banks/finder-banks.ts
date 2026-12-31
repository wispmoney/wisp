import {type Bank, bankShortName, shownBankNames} from '@wisp/contracts';

import {folded} from '@/utils/text-search';

export type SyncList = Record<string, readonly string[]>;

export type FinderBank = {
  name: string;
  country: string | null;
  guide?: string;
  listed?: string[];
  also?: string;
  logo?: string;
};

type KnownBank = Pick<Bank, 'id' | 'name' | 'memberNames' | 'country' | 'status'>;
type Listed = {name: string; country: string; logo?: string};

const LEFT_OUT = 'GB';
const COMPANY_WORDS = /\b(bank|group|ag|se|sa|nv|spa|plc|ab|asa|gmbh)\b/g;

const bareName = (name: string) =>
  folded(name)
    .replaceAll('.', '')
    .replace(COMPANY_WORDS, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const startsWithName = (name: string, start: string) =>
  folded(name).startsWith(folded(start)) && !/^[\p{L}\p{N}]/u.test(name.slice(start.length));

const isMember = ({memberNames = []}: KnownBank, name: string) =>
  memberNames.some((start) => startsWithName(name, start));

const namesOf = (bank: KnownBank) => shownBankNames(bankShortName(bank));

const isSameBank = (bank: KnownBank, name: string) =>
  namesOf(bank).some((own) => own === name || bareName(own) === bareName(name));

type Sources = {
  known: readonly KnownBank[];
  syncList: SyncList;
  logoOf: (country: string, name: string) => string | undefined;
};

export function finderBanks({known, syncList, logoOf}: Sources): FinderBank[] {
  const shown = known.filter(({country}) => country !== LEFT_OUT);
  const listed = Object.entries(syncList)
    .filter(([country]) => country !== LEFT_OUT)
    .flatMap(([country, names]) =>
      names.map((name): Listed => ({name, country, logo: logoOf(country, name)})),
    );
  const isIn = (bank: KnownBank, entry: Listed) =>
    bank.country === null || bank.country === entry.country;
  const itself = (bank: KnownBank) =>
    listed.filter((entry) => isIn(bank, entry) && isSameBank(bank, entry.name));
  const claimed = new Set(shown.flatMap(itself));

  const knownBanks = shown.map((bank): FinderBank => {
    const own = itself(bank);
    const members = listed.filter((entry) => isIn(bank, entry) && isMember(bank, entry.name));
    const countries = [...new Set([...own, ...members].map(({country}) => country))];
    const names = namesOf(bank).filter(
      (name) => name !== bank.name && name !== bankShortName(bank),
    );
    return {
      name: bank.name,
      country: bank.country,
      ...(bank.status === 'verified' && {guide: bank.id}),
      ...(countries.length > 0 && {listed: countries}),
      also: [bank.id, ...names].join(' '),
      ...logoField(own.find(({logo}) => logo)?.logo),
    };
  });
  const others = listed
    .filter((entry) => !claimed.has(entry))
    .map(({name, country, logo}): FinderBank => {
      const group = shown.find((bank) => bank.country === country && isMember(bank, name));
      return {
        name,
        country,
        ...(group?.status === 'verified' && {guide: group.id}),
        listed: [country],
        ...logoField(logo),
      };
    });
  return [...knownBanks, ...others];
}

const logoField = (logo: string | undefined) => (logo === undefined ? {} : {logo});
