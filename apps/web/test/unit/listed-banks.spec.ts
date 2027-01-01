import {BANK_LIST, type Bank, bankNameSpelling, bankShortName} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {catalogMatch, listedBankNamed} from '../../src/features/banking/utils/listed-banks';
import {guessedBankChoice} from '../../src/features/file-import/utils/layout-mapping';
import {
  PICKER_BANK_COUNTS,
  pickedBank,
  pickerBanks,
} from '../../src/features/file-import/utils/picked-bank';
import {layoutBank} from '../../src/features/file-import/utils/supported-files';

const bank = (fields: Pick<Bank, 'name' | 'country'> & Partial<Pick<Bank, 'logoCountry'>>) =>
  fields;

test("a listed bank's logo is the connectable bank of its name and country", () => {
  const catalog = [
    {name: 'Example Bank', country: 'DE', logo: {metadataUrl: 'de'}},
    {name: 'EXAMPLE  bank', country: 'NL', logo: {metadataUrl: 'nl'}},
    {name: 'Example App', country: 'LT', logo: {metadataUrl: 'lt'}},
    {name: 'Example Savings', country: 'NL', logo: {metadataUrl: 'savings'}},
  ];
  expect(
    catalogMatch(bank({name: 'Example Bank', country: 'NL'}), catalog)?.logo?.metadataUrl,
  ).toBe('nl');
  expect(
    catalogMatch(bank({name: 'Example Savings (also Example Regional)', country: 'NL'}), catalog)
      ?.logo?.metadataUrl,
  ).toBe('savings');
  expect(
    catalogMatch(bank({name: 'Example App', country: null, logoCountry: 'LT'}), catalog)?.logo
      ?.metadataUrl,
  ).toBe('lt');
  expect(catalogMatch(bank({name: 'Example App', country: null}), catalog)).toBeUndefined();
  expect(catalogMatch(bank({name: 'Example Bank', country: 'FR'}), catalog)).toBeUndefined();
});

test('every listed bank of several countries names the home country its logo is under', () => {
  expect(
    BANK_LIST.filter((listed) => listed.country === null && !listed.logoCountry).map(({id}) => id),
  ).toEqual([]);
});

test.each(['Santander Bank Polska', 'Erste  Bank polska', 'Erste Bank Polska (Santander)'])(
  'a renamed bank is found by %s: in the list, its logo and the search',
  (name) => {
    const renamed = listedBankNamed(name)!;
    expect(renamed.id).toBe('santander-pl');
    expect(bankShortName(renamed)).toBe('Erste Bank Polska');
    const other = {name: 'Santander Consumer Bank', country: 'PL'};
    const itself = {name, country: 'PL'};
    expect(catalogMatch(renamed, [other, itself])).toBe(itself);
    expect(pickerBanks('PL', bankNameSpelling(name))).toEqual([renamed]);
    expect(listedBankNamed(other.name)).toBeUndefined();
  },
);

test('a bank that closed to private customers is not offered, and its own import still shows it', () => {
  const closed = BANK_LIST.find(({id}) => id === 'ing-at')!;
  expect(pickerBanks('AT', 'ING')).toEqual([]);
  expect(pickerBanks(null, 'ING').map(({id}) => id)).toEqual(
    expect.arrayContaining(['ing-nl', 'ing-de', 'ing-be']),
  );
  expect(pickerBanks(null, '')).not.toContain(closed);
  expect(Object.fromEntries(PICKER_BANK_COUNTS).AT).toBe(
    pickerBanks('AT', '').filter(({country}) => country).length,
  );
  expect(pickedBank('ing-at')).toBe(closed);
  expect(layoutBank('ing-at')).toBe('ING');
});

test.each([
  ['Santander Bank Polska', 'Santander Bank Polska'],
  ['Erste Bank Polska (Santander)', 'Santander Bank Polska'],
  ['Erste Bank Polska', 'Erste Bank Polska'],
])('a file guessed as %s goes to the bank the owner has as %s', (guess, chosen) => {
  expect(guessedBankChoice(guess, ['Erste Bank Polska', 'Santander Bank Polska'])).toBe(chosen);
});
