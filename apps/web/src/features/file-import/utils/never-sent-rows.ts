import type {
  BankImportNeverSentKind,
  BankImportNeverSentRow,
  BankImportSummary,
} from '@wisp/contracts';

import {realText, withoutIbans} from '@/utils/account-numbers';
import {countLabel} from '@/utils/count-label';

export type NeverSentGroup = {key: string; label: string; rows: BankImportNeverSentRow[]};

export const NEVER_SENT_KINDS = [
  'not_in_bank',
  'removed_by_sync',
] as const satisfies readonly BankImportNeverSentKind[];

const transactions = (count: number) => countLabel(count, 'transaction');

export const NEVER_SENT_COPY: Record<
  BankImportNeverSentKind,
  {
    title: (count: number) => string;
    intro: (count: number) => string;
    add: (count: number) => string;
    adding: string;
    added: (count: number) => string;
    failed: (count: number) => string;
    failedAway: {title: string; description: string};
    noneLeft: string;
  }
> = {
  not_in_bank: {
    title: (count) => `${transactions(count)} not added`,
    intro: (count) =>
      count === 1
        ? "This is in your file, but your bank didn't send it to Wisp, so it wasn't added. Add it if you're missing it."
        : "These are in your file, but your bank didn't send them to Wisp, so they weren't added. Add any you're missing.",
    add: (count) => `Add ${transactions(count)}`,
    adding: 'Adding…',
    added: (count) => `${transactions(count)} added`,
    failed: (count) => `Couldn't add ${transactions(count)}. Try again.`,
    failedAway: {
      title: "Couldn't add all ticked transactions",
      description: 'Open the import to see which are left.',
    },
    noneLeft: 'No transactions left to add',
  },
  removed_by_sync: {
    title: (count) => `${transactions(count)} removed`,
    intro: (count) =>
      count === 1
        ? "Your bank didn't send this to Wisp, so it was removed when your account synced. Add it back if you're missing it."
        : "Your bank didn't send these to Wisp, so they were removed when your account synced. Add back any you're missing.",
    add: (count) => `Add back ${transactions(count)}`,
    adding: 'Adding back…',
    added: (count) => `${transactions(count)} added back`,
    failed: (count) => `Couldn't add back ${transactions(count)}. Try again.`,
    failedAway: {
      title: "Couldn't add back all ticked transactions",
      description: 'Open the import to see which are left.',
    },
    noneLeft: 'No transactions left to add back',
  },
};

export function neverSentCount(summary: BankImportSummary, kind: BankImportNeverSentKind) {
  return kind === 'not_in_bank' ? summary.rowsNotInBank : summary.rowsRemovedBySync;
}

const groupName = ({row}: BankImportNeverSentRow) =>
  realText(
    row.counterpartyName?.trim() ||
      row.description?.trim() ||
      row.remittanceInformation?.trim() ||
      'No description',
  );

export const rowsOfKind = (
  rows: readonly BankImportNeverSentRow[],
  kind: BankImportNeverSentKind,
) => rows.filter((row) => row.kind === kind);

export function neverSentRowTitle({row}: BankImportNeverSentRow, group: NeverSentGroup) {
  if (group.rows.length === 1) return group.label;
  return withoutIbans(row.description?.trim() || row.remittanceInformation?.trim() || group.label);
}

export function neverSentGroups(rows: readonly BankImportNeverSentRow[]): NeverSentGroup[] {
  const groups = new Map<string, NeverSentGroup>();
  for (const row of rows) {
    const name = groupName(row);
    const key = name.toLocaleLowerCase().replace(/\s+/g, ' ');
    const group = groups.get(key) ?? {key, label: withoutIbans(name), rows: []};
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (left, right) => right.rows.length - left.rows.length || left.key.localeCompare(right.key),
  );
}

export function firstRowsOf(groups: readonly NeverSentGroup[], count: number) {
  let left = count;
  return groups.flatMap((group) => {
    if (left <= 0) return [];
    const rows = group.rows.slice(0, left);
    left -= rows.length;
    return [{group, rows}];
  });
}
