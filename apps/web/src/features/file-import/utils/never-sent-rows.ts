import type {
  BankImportNeverSentKind,
  BankImportNeverSentRow,
  BankImportSummary,
} from '@wisp/contracts';

import {realText, withoutIbans} from '@/utils/account-numbers';
import {countLabel} from '@/utils/count-label';

export type NeverSentGroup = {key: string; label: string; rows: BankImportNeverSentRow[]};

export const NEVER_SENT_COPY: Record<
  BankImportNeverSentKind,
  {
    line: (count: number) => string;
    noun: string;
    intro: string;
    loading: string;
    list: string;
    add: string;
    adding: string;
    added: string;
    failed: (count: number) => string;
  }
> = {
  not_in_bank: {
    line: (count) => (count === 0 ? 'Added every row' : `${countLabel(count, 'row')} not added`),
    noun: 'row',
    intro:
      "Your bank's own records for these days don't include these rows, so they weren't added. Add any you know happened.",
    loading: 'Loading the rows not added',
    list: 'Rows not added',
    add: 'Add',
    adding: 'Adding…',
    added: 'Added',
    failed: (count) =>
      count === 1
        ? "Couldn't add the transaction"
        : `Couldn't add ${countLabel(count, 'transaction')}`,
  },
  removed_by_sync: {
    line: (count) =>
      count === 0
        ? 'Added back every removed transaction'
        : `${countLabel(count, 'transaction')} removed`,
    noun: 'transaction',
    intro:
      "Your bank's own records for these days don't include these, so the bank sync removed them. Add back any you know happened.",
    loading: 'Loading the removed transactions',
    list: 'Removed transactions',
    add: 'Add back',
    adding: 'Adding back…',
    added: 'Added back',
    failed: (count) =>
      count === 1
        ? "Couldn't add back the transaction"
        : `Couldn't add back ${countLabel(count, 'transaction')}`,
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

export function neverSentRowTitle(row: BankImportNeverSentRow) {
  return withoutIbans(
    row.row.description?.trim() ||
      row.row.remittanceInformation?.trim() ||
      row.row.counterpartyName?.trim() ||
      'Transaction',
  );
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
