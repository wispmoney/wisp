import type {FinderCountry} from './find-banks';

const SEVERAL_LANGUAGES: Record<string, string[]> = {
  BE: ['nl', 'fr', 'de'],
  CH: ['de', 'fr', 'it'],
  CY: ['el', 'tr'],
  FI: ['fi', 'sv'],
  IE: ['ga'],
  LU: ['fr', 'de', 'lb'],
};
const WITH_ARTICLE =
  /^(Bahamas|British |Comoros|Gambia|Isle of |Maldives|Philippines|Seychelles|U\.S\. |United )|(Islands|Netherlands|Republic|Territories)$/;

export const nameIn = (language: string, code: string) =>
  (new Intl.DisplayNames(language, {type: 'region'}).of(code) ?? code).replace(/[‘’]/g, "'");

export const languagesOf = (code: string) =>
  SEVERAL_LANGUAGES[code] ?? [new Intl.Locale(`und-${code}`).maximize().language];

export const countryName = (code: string) => nameIn('en', code);

export const countryInSentence = (name: string) => (WITH_ARTICLE.test(name) ? `the ${name}` : name);

export function namesInTheirLanguages(countries: readonly FinderCountry[]): Map<string, string[]> {
  const spoken = countries.filter(({hasBanks}) => hasBanks).flatMap(({code}) => languagesOf(code));
  const names = [...new Set(spoken)].map(
    (language) => new Intl.DisplayNames(language, {type: 'region'}),
  );
  return new Map(countries.map(({code}) => [code, names.flatMap((one) => one.of(code) ?? [])]));
}

export const byCountryName = (left: string, right: string) =>
  countryName(left).localeCompare(countryName(right), 'en');
