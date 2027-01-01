import {BANK_LIST, type Bank, OFFERED_BANKS, OTHER_BANK_ID, shownBankNames} from '@wisp/contracts';

import {browserRegion, countryName} from '@/utils/countries';
import {matchesSearch} from '@/utils/text-search';

export type PickedBankId = string | null;

export const UNTESTED_NOTE =
  "Files from this bank haven't been tested yet. You may have to check the columns once.";

export function pickedBank(id: PickedBankId): Bank | null {
  return BANK_LIST.find((bank) => bank.id === id) ?? null;
}

export const isPickable = (id: string) => id === OTHER_BANK_ID || pickedBank(id) !== null;

export function bankWhere(bank: Pick<Bank, 'country'>) {
  return bank.country ? countryName(bank.country) : 'Several countries';
}

export const PICKER_COUNTRIES = [
  'AT',
  'BE',
  'BG',
  'CH',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GB',
  'GR',
  'HR',
  'HU',
  'IE',
  'IS',
  'IT',
  'LI',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'NO',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
] as const;

export const isPickerCountry = (code: string) =>
  (PICKER_COUNTRIES as readonly string[]).includes(code);

export const PICKER_BANK_COUNTS = PICKER_COUNTRIES.map(
  (code) => [code, OFFERED_BANKS.filter((bank) => bank.country === code).length] as const,
);

const FIRST_COUNTRY = PICKER_COUNTRIES.reduce((first, code) =>
  countryName(code).localeCompare(countryName(first)) < 0 ? code : first,
);

const TIME_ZONE_COUNTRIES: Record<string, (typeof PICKER_COUNTRIES)[number]> = {
  'Europe/Vienna': 'AT',
  'Europe/Brussels': 'BE',
  'Europe/Sofia': 'BG',
  'Europe/Zurich': 'CH',
  'Asia/Nicosia': 'CY',
  'Asia/Famagusta': 'CY',
  'Europe/Nicosia': 'CY',
  'Europe/Prague': 'CZ',
  'Europe/Berlin': 'DE',
  'Europe/Busingen': 'DE',
  'Europe/Copenhagen': 'DK',
  'Europe/Tallinn': 'EE',
  'Europe/Madrid': 'ES',
  'Africa/Ceuta': 'ES',
  'Atlantic/Canary': 'ES',
  'Europe/Helsinki': 'FI',
  'Europe/Paris': 'FR',
  'Europe/London': 'GB',
  'Europe/Athens': 'GR',
  'Europe/Zagreb': 'HR',
  'Europe/Budapest': 'HU',
  'Europe/Dublin': 'IE',
  'Atlantic/Reykjavik': 'IS',
  'Europe/Rome': 'IT',
  'Europe/Vaduz': 'LI',
  'Europe/Vilnius': 'LT',
  'Europe/Luxembourg': 'LU',
  'Europe/Riga': 'LV',
  'Europe/Malta': 'MT',
  'Europe/Amsterdam': 'NL',
  'Europe/Oslo': 'NO',
  'Europe/Warsaw': 'PL',
  'Europe/Lisbon': 'PT',
  'Atlantic/Azores': 'PT',
  'Atlantic/Madeira': 'PT',
  'Europe/Bucharest': 'RO',
  'Europe/Stockholm': 'SE',
  'Europe/Ljubljana': 'SI',
  'Europe/Bratislava': 'SK',
};

export function likelyPickerCountry(timeZone: string | undefined): string {
  return (
    browserRegion(isPickerCountry) ??
    (timeZone ? TIME_ZONE_COUNTRIES[timeZone] : undefined) ??
    FIRST_COUNTRY
  );
}

export function pickerBanks(country: string | null, query: string): readonly Bank[] {
  const listed =
    country === null
      ? OFFERED_BANKS
      : [
          ...OFFERED_BANKS.filter((bank) => bank.country === country),
          ...OFFERED_BANKS.filter((bank) => bank.country === null),
        ];
  return query
    ? listed.filter((bank) =>
        matchesSearch(`${shownBankNames(bank.name).join(' ')} ${bankWhere(bank)}`, query),
      )
    : listed;
}
