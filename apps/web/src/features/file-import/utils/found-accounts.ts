import type {BankImportPreview, BankImportPreviewAccount, BankImportSummary} from '@wisp/contracts';

import {realAccountName} from '@/features/banking/utils/bank-account-name';

export function typedAlias(
  account: BankImportPreviewAccount,
  typed: string,
): string | null | undefined {
  const name = typed.trim();
  const next = name === '' || name === realAccountName({...account, alias: null}) ? null : name;
  return next === account.alias ? undefined : next;
}

export function importedAccountIds(
  accounts: readonly BankImportPreviewAccount[],
  summary: Pick<BankImportSummary, 'accounts'>,
): (string | null)[] {
  const taken = new Set<string>(accounts.flatMap(({id}) => (id ? [id] : [])));
  return accounts.map((account) => {
    if (account.id) return summary.accounts.some(({id}) => id === account.id) ? account.id : null;
    const id =
      sameNamed(summary, account, taken, true) ?? sameNamed(summary, account, taken, false);
    if (id) taken.add(id);
    return id;
  });
}

function sameNamed(
  summary: Pick<BankImportSummary, 'accounts'>,
  account: BankImportPreviewAccount,
  taken: ReadonlySet<string>,
  created: boolean,
): string | null {
  return (
    summary.accounts.find(
      (other) =>
        other.created === created &&
        !taken.has(other.id) &&
        other.name === account.name &&
        other.currency === account.currency,
    )?.id ?? null
  );
}

export const namesIn = ({
  names,
  preview,
}: {
  names?: readonly string[];
  preview: Pick<BankImportPreview, 'accounts'>;
}) => names ?? preview.accounts.map((account) => realAccountName(account));
