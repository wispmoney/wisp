import {BANK_LIST, type Bank, type BankImportSummary} from '@wisp/contracts';

import {pickedBank} from './picked-bank';

export type OwnBank = {bank: Bank; importedAt: string};

function bankOfLayout(layout: string | null) {
  const banks = layout ? BANK_LIST.filter(({layouts}) => layouts.includes(layout)) : [];
  return banks.length === 1 ? banks[0] : null;
}

export function ownBanks(
  imports: readonly Pick<BankImportSummary, 'bankId' | 'layout' | 'createdAt'>[],
): OwnBank[] {
  const latest = new Map<string, OwnBank>();
  for (const {bankId, layout, createdAt} of imports) {
    const bank = pickedBank(bankId) ?? bankOfLayout(layout);
    if (!bank) continue;
    const known = latest.get(bank.id);
    if (!known || known.importedAt < createdAt) latest.set(bank.id, {bank, importedAt: createdAt});
  }
  return [...latest.values()].sort((left, right) => (left.importedAt < right.importedAt ? 1 : -1));
}
