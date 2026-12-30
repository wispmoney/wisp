import type {Bank, BankImportSummary} from '@wisp/contracts';

import {pickedBank} from './picked-bank';
import {bankOfLayout} from './supported-files';

export type OwnBank = {bank: Bank; importedAt: string};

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
