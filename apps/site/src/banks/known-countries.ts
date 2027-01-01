import {ISO_COUNTRY_CODES} from '@wisp/contracts';

import {byCountryName, countryName, languagesOf, nameIn} from './countries';
import type {FinderCountry} from './find-banks';

const OTHER_NAMES: Record<string, string[]> = {
  AE: ['UAE'],
  CD: ['DR Congo', 'Democratic Republic of the Congo'],
  CG: ['Congo', 'Republic of the Congo'],
  CI: ['Ivory Coast'],
  CV: ['Cabo Verde'],
  CZ: ['Czech Republic'],
  GB: ['UK', 'Great Britain'],
  HK: ['Hong Kong'],
  MM: ['Burma'],
  MO: ['Macao', 'Macau'],
  NL: ['Holland'],
  PS: ['Palestine'],
  SZ: ['Swaziland'],
  TL: ['East Timor'],
  TR: ['Turkey'],
  US: ['USA', 'America'],
};
const EUROPE =
  'AD AL AM AT AZ BA BE BG BY CH CY CZ DE DK EE ES FI FR GB GE GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK';
const LARGER_ELSEWHERE =
  'AE AR AU BD BR CA CL CN CO EG ET GH ID IL IN JP KE KR MA MX MY NG NZ PE PH PK SA SG TH TN TW US VN ZA';
const OFFERED_CODES = `${EUROPE} ${LARGER_ELSEWHERE}`.split(' ');

const spelledOut = (name: string) =>
  /&|St\. /.test(name) ? [name.replace('&', 'and').replace('St. ', 'Saint ')] : [];

type Uses = Pick<FinderCountry, 'hasBanks' | 'isOffered'>;

export function finderCountry(code: string, uses: Uses): FinderCountry {
  const name = countryName(code);
  const own = new Set(languagesOf(code).map((language) => nameIn(language, code)));
  own.delete(name);
  const other = [...(OTHER_NAMES[code] ?? []), ...spelledOut(name)];
  return {code, name, own: [...own], other, ...uses};
}

export function knownCountries(withBanks: ReadonlySet<string>): FinderCountry[] {
  const offered = new Set([...OFFERED_CODES, ...withBanks]);
  const others = ISO_COUNTRY_CODES.difference(offered);
  const named = (codes: ReadonlySet<string>, isOffered: boolean) =>
    [...codes]
      .toSorted(byCountryName)
      .map((code) => finderCountry(code, {hasBanks: withBanks.has(code), isOffered}));
  return [...named(offered, true), ...named(others, false)];
}
