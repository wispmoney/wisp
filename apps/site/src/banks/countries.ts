import type {FinderCountry} from './find-banks';

const SEVERAL_LANGUAGES: Record<string, string[]> = {
  BE: ['nl', 'fr', 'de'],
  CY: ['el', 'tr'],
  FI: ['fi', 'sv'],
  IE: ['ga'],
  LU: ['fr', 'de', 'lb'],
};

const nameIn = (language: string, code: string) =>
  new Intl.DisplayNames(language, {type: 'region'}).of(code) ?? code;

const languagesOf = (code: string) =>
  SEVERAL_LANGUAGES[code] ?? [new Intl.Locale(`und-${code}`).maximize().language];

export const countryName = (code: string) => nameIn('en', code);

export function finderCountry(code: string): FinderCountry {
  const name = countryName(code);
  const own = new Set(languagesOf(code).map((language) => nameIn(language, code)));
  own.delete(name);
  return {code, name, own: [...own]};
}

export const byCountryName = (left: string, right: string) =>
  countryName(left).localeCompare(countryName(right), 'en');
