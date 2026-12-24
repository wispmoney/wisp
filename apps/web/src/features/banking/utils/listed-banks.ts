import {BANK_LIST, type Bank, bankNameKey} from '@wisp/contracts';

export function bankShortName(bank: Pick<Bank, 'name'>) {
  return bank.name.replace(/\s*\(.*\)$/, '');
}

export function listedBankNamed(name: string): Bank | undefined {
  const key = bankNameKey(name);
  return BANK_LIST.find(
    (bank) => bankNameKey(bank.name) === key || bankNameKey(bankShortName(bank)) === key,
  );
}

type CatalogBank = {name: string; country: string};

export function catalogMatch<T extends CatalogBank>(
  bank: Pick<Bank, 'name' | 'country' | 'logoCountry'>,
  catalog: readonly T[],
): T | undefined {
  const country = bank.country ?? bank.logoCountry;
  if (!country) return undefined;
  const name = bankNameKey(bankShortName(bank));
  return catalog.find((entry) => entry.country === country && bankNameKey(entry.name) === name);
}
