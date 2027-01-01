import type {FinderCountry} from './find-banks';

const SEVERAL_LANGUAGES: Record<string, string[]> = {
  BE: ['nl', 'fr', 'de'],
  CH: ['de', 'fr', 'it'],
  CY: ['el', 'tr'],
  FI: ['fi', 'sv'],
  IE: ['ga'],
  LU: ['fr', 'de', 'lb'],
};
const OTHER_NAMES: Record<string, string[]> = {
  AE: ['UAE'],
  CZ: ['Czech Republic'],
  GB: ['UK', 'Great Britain'],
  NL: ['Holland'],
  TR: ['Turkey'],
  US: ['USA', 'America'],
};
const EUROPE =
  'AD AL AM AT AZ BA BE BG BY CH CY CZ DE DK EE ES FI FR GB GE GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK';
const LARGER_ELSEWHERE =
  'AE AR AU BD BR CA CL CN CO EG ET GH ID IL IN JP KE KR MA MX MY NG NZ PE PH PK SA SG TH TN TW US VN ZA';
const WITH_ARTICLE = /^(Netherlands|Philippines|United )/;

export const COUNTRY_CODES = `${EUROPE} ${LARGER_ELSEWHERE}`.split(' ');

const nameIn = (language: string, code: string) =>
  new Intl.DisplayNames(language, {type: 'region'}).of(code) ?? code;

const languagesOf = (code: string) =>
  SEVERAL_LANGUAGES[code] ?? [new Intl.Locale(`und-${code}`).maximize().language];

export const countryName = (code: string) => nameIn('en', code);

export const countryInSentence = (name: string) => (WITH_ARTICLE.test(name) ? `the ${name}` : name);

export function finderCountry(code: string, hasBanks: boolean): FinderCountry {
  const name = countryName(code);
  const own = new Set(languagesOf(code).map((language) => nameIn(language, code)));
  own.delete(name);
  return {code, name, own: [...own], other: OTHER_NAMES[code] ?? [], hasBanks};
}

export function namesInTheirLanguages(countries: readonly FinderCountry[]): Map<string, string[]> {
  const spoken = countries.filter(({hasBanks}) => hasBanks).flatMap(({code}) => languagesOf(code));
  const names = [...new Set(spoken)].map(
    (language) => new Intl.DisplayNames(language, {type: 'region'}),
  );
  return new Map(countries.map(({code}) => [code, names.flatMap((one) => one.of(code) ?? [])]));
}

export const byCountryName = (left: string, right: string) =>
  countryName(left).localeCompare(countryName(right), 'en');
