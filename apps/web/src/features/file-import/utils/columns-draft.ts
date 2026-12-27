import {
  BANK_IMPORT_LAYOUT_FIELDS,
  type BankImportDateFormat,
  type BankImportLayoutErrorCode,
  type BankImportLayoutField,
  type BankImportLayoutMapping,
  type CorrectBankImportLayoutProposalRequest,
  bankImportLayoutErrorMessage,
} from '@wisp/contracts';

import {fieldName} from './layout-mapping';

type Direction = 'moneyIn' | 'moneyOut';
type NameField = 'counterparty' | 'counterpartyAccount';
export type ColumnUse = BankImportLayoutField | `${NameField}:${Direction}`;
type UsedColumn = {column: number; use: ColumnUse};

export type ColumnsDraft = {
  used: readonly UsedColumn[];
  minusMeans: Direction;
  words: Record<Direction, string>;
  balance: BankImportLayoutMapping['balance'];
  dateFormat: BankImportDateFormat;
};

const NAME_FIELDS: readonly BankImportLayoutField[] = ['counterparty', 'counterpartyAccount'];
const ONE_AMOUNT: readonly ColumnUse[] = ['amount', 'direction'];
const TWO_AMOUNTS: readonly ColumnUse[] = ['moneyOut', 'moneyIn'];
const DATES: readonly ColumnUse[] = ['date', 'transactionDate', 'valueDate', 'settlementDate'];
const MAY_REPEAT: ColumnUse = 'description';

const NOT_USED = '';

const fieldOf = (use: ColumnUse) => use.split(':')[0] as BankImportLayoutField;
const directionOf = (use: ColumnUse) => use.split(':')[1] as Direction | undefined;

const labelOf = (use: ColumnUse) => fieldName(fieldOf(use), directionOf(use));

const USES: readonly ColumnUse[] = BANK_IMPORT_LAYOUT_FIELDS.flatMap((field): ColumnUse[] =>
  NAME_FIELDS.includes(field)
    ? [field, `${field as NameField}:moneyOut`, `${field as NameField}:moneyIn`]
    : [field],
);
const STARTS_GROUP: readonly ColumnUse[] = [
  'date',
  'amount',
  'currency',
  'counterparty',
  'description',
];

const COLUMN_USES = [
  {value: NOT_USED, label: 'Not used'},
  ...USES.map((use) => ({
    value: use,
    label: labelOf(use),
    startsGroup: STARTS_GROUP.includes(use),
  })),
];

export function draftOf(mapping: BankImportLayoutMapping): ColumnsDraft {
  return {
    used: mapping.columns.map(({field, column, onlyFor}) => ({
      column,
      use: onlyFor ? (`${field as NameField}:${onlyFor}` as const) : field,
    })),
    minusMeans: mapping.amount === 'positiveOut' ? 'moneyIn' : 'moneyOut',
    words: mapping.direction ?? {moneyOut: '', moneyIn: ''},
    balance: mapping.balance,
    dateFormat: mapping.dateFormat,
  };
}

const usesOf = ({used}: ColumnsDraft, column: number) =>
  used.filter((one) => one.column === column).map(({use}) => use);
const uses = ({used}: ColumnsDraft, use: ColumnUse) => used.some((one) => one.use === use);
export const columnOf = ({used}: ColumnsDraft, use: ColumnUse) =>
  used.find((one) => one.use === use)?.column ?? null;

const AND = '+';
const partsOf = (choice: string) => (choice === NOT_USED ? [] : choice.split(AND)) as ColumnUse[];
const withPending = (use: ColumnUse) => [use, 'pending'].join(AND);

export function chosenFor(draft: ColumnsDraft, column: number) {
  const all = usesOf(draft, column);
  return USES.filter((use) => all.includes(use)).join(AND);
}

export function choicesFor(proposed: BankImportLayoutMapping, draft: ColumnsDraft, column: number) {
  const held = [chosenFor(draftOf(proposed), column), chosenFor(draft, column)];
  const marksPending = held.some((choice) => partsOf(choice).includes('pending'));
  const shared = new Set([
    ...(marksPending ? DATES : DATES.slice(0, 1)).map(withPending),
    ...held.filter((choice) => partsOf(choice).length > 1),
  ]);
  return COLUMN_USES.flatMap((one) => [
    one,
    ...[...shared]
      .filter((choice) => partsOf(choice)[0] === one.value)
      .map((choice) => ({value: choice, label: nameOf(choice)})),
  ]);
}

function nameOf(choice: string) {
  const [first, ...others] = partsOf(choice).map(labelOf);
  return [first, ...others.map((name) => name.charAt(0).toLowerCase() + name.slice(1))].join(
    ' and ',
  );
}

export const holdsDate = (draft: ColumnsDraft, column: number) =>
  usesOf(draft, column).some((use) => DATES.includes(use));

function excludes(chosen: ColumnUse, other: ColumnUse) {
  if (chosen === other) return chosen !== MAY_REPEAT;
  if (ONE_AMOUNT.includes(chosen)) return TWO_AMOUNTS.includes(other);
  if (TWO_AMOUNTS.includes(chosen)) return ONE_AMOUNT.includes(other);
  const isSplitName = fieldOf(chosen) === fieldOf(other);
  return isSplitName && (directionOf(chosen) === undefined) !== (directionOf(other) === undefined);
}

export function chooseUse(draft: ColumnsDraft, column: number, choice: string): ColumnsDraft {
  if (choice === chosenFor(draft, column)) return draft;
  const chosen = partsOf(choice);
  const kept = draft.used.filter(
    (one) => one.column !== column && !chosen.some((use) => excludes(use, one.use)),
  );
  const place = draft.used.findIndex((one) => one.column === column);
  const before = place === -1 ? kept : kept.filter((one) => draft.used.indexOf(one) < place);
  return {
    ...draft,
    used: [
      ...before,
      ...chosen.map((use) => ({column, use})),
      ...kept.filter((one) => !before.includes(one)),
    ],
  };
}

export function amountKind(draft: ColumnsDraft): BankImportLayoutMapping['amount'] {
  if (TWO_AMOUNTS.some((use) => uses(draft, use))) return 'debitCredit';
  if (uses(draft, 'direction')) return 'direction';
  return draft.minusMeans === 'moneyOut' ? 'signed' : 'positiveOut';
}

export function correctionOf(
  draft: ColumnsDraft,
  accountLine: number | null,
): CorrectBankImportLayoutProposalRequest {
  const amount = amountKind(draft);
  return {
    columns: draft.used.map(({column, use}) => {
      const onlyFor = directionOf(use);
      return {field: fieldOf(use), column, ...(onlyFor ? {onlyFor} : {})};
    }),
    amount,
    direction: amount === 'direction' ? draft.words : null,
    balance: uses(draft, 'balance') ? draft.balance : null,
    accountLine: uses(draft, 'account') ? null : accountLine,
    dateFormat: draft.dateFormat,
  };
}

const said = (code: BankImportLayoutErrorCode) => bankImportLayoutErrorMessage({code});

function amountProblem(draft: ColumnsDraft) {
  const kind = amountKind(draft);
  if (kind === 'debitCredit')
    return TWO_AMOUNTS.every((use) => uses(draft, use)) ? null : said('money_columns_missing');
  if (!uses(draft, 'amount'))
    return said(kind === 'direction' ? 'direction_columns_missing' : 'amount_column_missing');
  if (kind !== 'direction') return null;
  const [moneyOut, moneyIn] = [draft.words.moneyOut.trim(), draft.words.moneyIn.trim()];
  if (!moneyOut || !moneyIn) return said('direction_words_missing');
  return moneyOut === moneyIn ? 'Enter two different words for money out and money in.' : null;
}

function nameProblem(draft: ColumnsDraft) {
  for (const field of ['counterparty', 'counterpartyAccount'] as const) {
    const missing = (['moneyOut', 'moneyIn'] as const).filter(
      (direction) => !uses(draft, `${field}:${direction}`),
    );
    if (missing.length === 1)
      return `Choose a column for "${labelOf(`${field}:${missing[0]}`)}" too.`;
  }
  return null;
}

export function draftProblem(draft: ColumnsDraft, misfit: string | null) {
  if (!uses(draft, 'date')) return said('date_column_missing');
  return (
    amountProblem(draft) ??
    nameProblem(draft) ??
    (uses(draft, 'balance') && draft.balance === null ? said('balance_side_missing') : null) ??
    (misfit === null ? null : `${misfit} doesn't fit this date order.`)
  );
}
