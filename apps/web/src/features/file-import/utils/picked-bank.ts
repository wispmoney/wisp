import {BANK_LIST, type Bank, bankNameKey} from '@wisp/contracts';

import {browserRegion, countryName} from '@/utils/countries';
import {matchesSearch} from '@/utils/text-search';

/** The bank the owner picked: a `BANK_LIST` id or `OTHER_BANK_ID`; null when they picked none, as for a page drop. */
export type PickedBankId = string | null;

export const UNTESTED_NOTE =
  "No file from this bank has been read yet. If one can't be read straight away, you'll be asked to check its columns once.";

export function pickedBank(id: PickedBankId): Bank | null {
  return BANK_LIST.find((bank) => bank.id === id) ?? null;
}

export function bankShortName(bank: Pick<Bank, 'name'>) {
  return bank.name.replace(/\s*\(.*\)$/, '');
}

/** The listed bank an imported account's bank name names, by its name or its name without the note in brackets. */
export function listedBankNamed(name: string): Bank | undefined {
  const key = bankNameKey(name);
  return BANK_LIST.find(
    (bank) => bankNameKey(bank.name) === key || bankNameKey(bankShortName(bank)) === key,
  );
}

export function bankWhere(bank: Pick<Bank, 'country'>) {
  return bank.country ? countryName(bank.country) : 'Several countries';
}

/** The countries the bank picker and a "Tell us your bank" request offer: the EEA, Switzerland and the United Kingdom. */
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

export const PICKER_COUNTRY_OPTIONS = PICKER_COUNTRIES.map((code) => ({
  code,
  label: countryName(code),
  bankCount: BANK_LIST.filter((bank) => bank.country === code).length,
})).sort((left, right) => left.label.localeCompare(right.label));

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
    PICKER_COUNTRY_OPTIONS[0].code
  );
}

export function pickerBanks(country: string, query: string): readonly Bank[] {
  if (query.trim())
    return BANK_LIST.filter((bank) => matchesSearch(`${bank.name} ${bankWhere(bank)}`, query));
  return [
    ...BANK_LIST.filter((bank) => bank.country === country),
    ...BANK_LIST.filter((bank) => bank.country === null),
  ];
}

type CatalogBank = {name: string; country: string};

/**
 * The connectable bank whose logo a listed bank shows: the one of the same name (ignoring case, spacing and a note in
 * brackets) in the bank's country, or for a bank of several countries its `logoCountry`. Undefined when none is.
 */
export function catalogMatch<T extends CatalogBank>(
  bank: Pick<Bank, 'name' | 'country' | 'logoCountry'>,
  catalog: readonly T[],
): T | undefined {
  const country = bank.country ?? bank.logoCountry;
  if (!country) return undefined;
  const name = bankNameKey(bankShortName(bank));
  return catalog.find((entry) => entry.country === country && bankNameKey(entry.name) === name);
}
