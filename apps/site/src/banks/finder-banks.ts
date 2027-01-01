import {type Bank, bankShortName, shownBankNames} from '@wisp/contracts';

import {folded} from '@/utils/text-search';

import {isLeftOut, isSameName} from './bank-names';
import {byCountryName, countryInSentence, countryName} from './countries';

type SyncList = Record<string, readonly string[]>;

export type FinderBank = {
  name: string;
  country: string | null;
  guide?: string;
  listed?: string[];
  also?: string[];
  logo?: string;
};

export const countriesWithSync = ({country, listed}: FinderBank) =>
  country === null
    ? listed?.toSorted(byCountryName).map((code) => countryInSentence(countryName(code)))
    : undefined;

type KnownBank = Pick<Bank, 'id' | 'name' | 'memberNames' | 'country' | 'status'>;
type Listed = {name: string; country: string; logo?: string};

const startsWithName = (name: string, start: string) =>
  folded(name).startsWith(folded(start)) && !/^[\p{L}\p{N}]/u.test(name.slice(start.length));

const isMember = ({memberNames = []}: KnownBank, name: string) =>
  memberNames.some((start) => startsWithName(name, start));

const namesOf = (bank: KnownBank) => shownBankNames(bankShortName(bank));

const isSameBank = (bank: KnownBank, name: string) =>
  namesOf(bank).some((own) => isSameName(own, name));

type Sources = {
  known: readonly KnownBank[];
  syncList: SyncList;
  logoOf: (country: string, name: string) => string | undefined;
  pictureOf: (logo: string) => string;
  isLogoRemoved: (name: string) => boolean;
};

export function finderBanks({
  known,
  syncList,
  logoOf,
  pictureOf,
  isLogoRemoved,
}: Sources): FinderBank[] {
  const shown = known.filter(({country}) => !isLeftOut(country));
  const all = Object.entries(syncList)
    .filter(([country]) => !isLeftOut(country))
    .flatMap(([country, names]) =>
      names.map((name): Listed => ({
        name,
        country,
        logo: logoOf(country, name),
      })),
    );
  const isIn = (bank: KnownBank, entry: Listed) =>
    bank.country === null || bank.country === entry.country;
  const withoutLogo = shown.filter((bank) => [bank.name, ...namesOf(bank)].some(isLogoRemoved));
  const removedPictures = new Set(
    all
      .filter(
        (entry) =>
          isLogoRemoved(entry.name) ||
          withoutLogo.some((bank) => isIn(bank, entry) && isSameBank(bank, entry.name)),
      )
      .flatMap(({logo}) => (logo ? pictureOf(logo) : [])),
  );
  const listed = all.map((entry) =>
    entry.logo && removedPictures.has(pictureOf(entry.logo)) ? {...entry, logo: undefined} : entry,
  );
  const itself = (bank: KnownBank) =>
    listed.filter((entry) => isIn(bank, entry) && isSameBank(bank, entry.name));
  const claimed = new Set(shown.flatMap(itself));

  const knownBanks = shown.map((bank): FinderBank => {
    const own = itself(bank);
    const members = listed.filter((entry) => isIn(bank, entry) && isMember(bank, entry.name));
    const countries = [...new Set([...own, ...members].map(({country}) => country))];
    const names = new Set([
      ...namesOf(bank),
      ...(bank.memberNames ?? []),
      ...own.map(({name}) => name),
    ]);
    names.delete(bank.name);
    names.delete(bankShortName(bank));
    const logo = own.find((entry) => entry.logo)?.logo;
    return {
      name: bank.name,
      country: bank.country,
      ...(bank.status === 'verified' && {guide: bank.id}),
      ...(countries.length > 0 && {listed: countries}),
      ...(names.size > 0 && {also: [...names]}),
      ...logoField(logo),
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
