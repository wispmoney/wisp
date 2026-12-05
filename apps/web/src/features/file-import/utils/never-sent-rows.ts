import type {
  BankImportNeverSentKind,
  BankImportNeverSentRow,
  BankImportSummary,
} from '@wisp/contracts';

import {plural} from './import-format';

export type NeverSentGroup = {key: string; label: string; rows: BankImportNeverSentRow[]};

/**
 * What each list of rows the bank never sent says: rows the import didn't add (`not_in_bank`), which the owner adds,
 * and rows of the import a later sync removed (`removed_by_sync`), which the owner adds back.
 */
export const NEVER_SENT_COPY: Record<
  BankImportNeverSentKind,
  {
    line: (count: number) => string;
    intro: string;
    loading: string;
    add: string;
    adding: string;
    added: string;
    failed: (count: number) => string;
  }
> = {
  not_in_bank: {
    line: (count) =>
      count === 0 ? 'Added every row not added' : `${plural(count, 'row')} not added`,
    intro:
      "Your bank's own records for these days don't include these rows, so Wisp didn't add them. Add any you know happened.",
    loading: 'Loading the rows not added',
    add: 'Add',
    adding: 'Adding…',
    added: 'Added',
    failed: (count) =>
      count === 1 ? "Couldn't add the transaction" : `Couldn't add ${plural(count, 'transaction')}`,
  },
  removed_by_sync: {
    line: (count) =>
      count === 0
        ? 'Added back every removed transaction'
        : `${plural(count, 'transaction')} removed`,
    intro:
      "Your bank's own records for these days don't include these, so Wisp removed them. Add back any you know happened.",
    loading: 'Loading the removed transactions',
    add: 'Add back',
    adding: 'Adding back…',
    added: 'Added back',
    failed: (count) =>
      count === 1
        ? "Couldn't add back the transaction"
        : `Couldn't add back ${plural(count, 'transaction')}`,
  },
};

export function neverSentCount(summary: BankImportSummary, kind: BankImportNeverSentKind) {
  return kind === 'not_in_bank' ? summary.rowsNotInBank : summary.rowsRemovedBySync;
}

const groupLabel = ({row}: BankImportNeverSentRow) =>
  row.counterpartyName?.trim() ||
  row.description?.trim() ||
  row.remittanceInformation?.trim() ||
  'No description';

export function neverSentRowTitle(row: BankImportNeverSentRow) {
  return (
    row.row.description?.trim() ||
    row.row.remittanceInformation?.trim() ||
    row.row.counterpartyName?.trim() ||
    'Transaction'
  );
}

/**
 * The rows by counterparty, else description, compared without case or spacing, so a kind of payment the bank leaves
 * out is one group. Largest group first, then by name; rows in booking order as the API lists them.
 */
export function neverSentGroups(rows: readonly BankImportNeverSentRow[]): NeverSentGroup[] {
  const groups = new Map<string, NeverSentGroup>();
  for (const row of rows) {
    const label = groupLabel(row);
    const key = label.toLocaleLowerCase().replace(/\s+/g, ' ');
    const group = groups.get(key) ?? {key, label, rows: []};
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (left, right) => right.rows.length - left.rows.length || left.label.localeCompare(right.label),
  );
}
