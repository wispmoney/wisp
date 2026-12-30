import {BANK_LIST, type Bank, bankNameSpelling, bankShortName} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {catalogMatch, listedBankNamed} from '../../src/features/banking/utils/listed-banks';
import {guessedBankChoice} from '../../src/features/file-import/utils/layout-mapping';
import {pickerBanks} from '../../src/features/file-import/utils/picked-bank';

const bank = (fields: Pick<Bank, 'name' | 'country'> & Partial<Pick<Bank, 'logoCountry'>>) =>
  fields;

test("a listed bank's logo is the connectable bank of its name and country", () => {
  const catalog = [
    {name: 'Example Bank', country: 'DE', logoUrl: 'de'},
    {name: 'EXAMPLE  bank', country: 'NL', logoUrl: 'nl'},
    {name: 'Example App', country: 'LT', logoUrl: 'lt'},
    {name: 'Example Savings', country: 'NL', logoUrl: 'savings'},
  ];
  expect(catalogMatch(bank({name: 'Example Bank', country: 'NL'}), catalog)?.logoUrl).toBe('nl');
  expect(
    catalogMatch(bank({name: 'Example Savings (also Example Regional)', country: 'NL'}), catalog)
      ?.logoUrl,
  ).toBe('savings');
  expect(
    catalogMatch(bank({name: 'Example App', country: null, logoCountry: 'LT'}), catalog)?.logoUrl,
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

test.each([
  ['Santander Bank Polska', 'Santander Bank Polska'],
  ['Erste Bank Polska (Santander)', 'Santander Bank Polska'],
  ['Erste Bank Polska', 'Erste Bank Polska'],
])('a file guessed as %s goes to the bank the owner has as %s', (guess, chosen) => {
  expect(guessedBankChoice(guess, ['Erste Bank Polska', 'Santander Bank Polska'])).toBe(chosen);
});
