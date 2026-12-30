import {BANK_LIST, type Bank, bankShortName, showsSameBank} from '@wisp/contracts';

export function listedBankNamed(name: string): Bank | undefined {
  return BANK_LIST.find(
    (bank) => showsSameBank(bank.name, name) || showsSameBank(bankShortName(bank), name),
  );
}

type CatalogBank = {name: string; country: string};

export function catalogMatch<T extends CatalogBank>(
  bank: Pick<Bank, 'name' | 'country' | 'logoCountry'>,
  catalog: readonly T[],
): T | undefined {
  const country = bank.country ?? bank.logoCountry;
  if (!country) return undefined;
  const name = bankShortName(bank);
  return catalog.find((entry) => entry.country === country && showsSameBank(entry.name, name));
}
