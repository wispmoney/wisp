import {
  type DataCoverage,
  type DataCoverageAccount,
  MAX_DAYS_BEHIND,
  type ReportScope,
} from '@wisp/contracts';

import {daysAfter, wrappedRangeLabel} from '@/utils/day-labels';
import {onlyItem} from '@/utils/only-item';
import {pairsOf} from '@/utils/pairs-of';

type HeldBack = ReportScope['heldBackBy'][number];
type OutOfDate = ReportScope['outOfDate'][number];

export type ScopeNotes = {
  chosen: string[] | undefined;
  behind: HeldBack[];
  others: string[];
  outOfDate: OutOfDate[];
};

const idsOf = (accounts: readonly {bankAccountId: string}[]) =>
  accounts.map(({bankAccountId}) => bankAccountId);

function canLeaveOut({behind, others, outOfDate}: ScopeNotes) {
  const old = idsOf(outOfDate);
  return behind.length > 0 && others.some((id) => !old.includes(id));
}

export type MissingData = {behind: HeldBack[]; old: HeldBack[]; empty: OutOfDate[]};

const hasData = (account: OutOfDate): account is HeldBack => account.coveredThrough !== null;

export function missingDataOf(notes: ScopeNotes): MissingData | undefined {
  const behind = canLeaveOut(notes) ? notes.behind : [];
  const old = notes.outOfDate.filter(hasData);
  const empty = notes.outOfDate.filter((account) => !hasData(account));
  return behind.length + notes.outOfDate.length > 0 ? {behind, old, empty} : undefined;
}

export function shownNotes(
  {bankAccountIds, heldBackBy, outOfDate}: ReportScope,
  chosen: string[] | undefined,
): ScopeNotes {
  const isRead = !chosen || bankAccountIds.every((id) => chosen.includes(id));
  const behind = isRead ? heldBackBy : [];
  const late = idsOf(behind);
  return {
    chosen,
    behind,
    others: bankAccountIds.filter((id) => !late.includes(id)),
    outOfDate: outOfDate.filter(({bankAccountId}) => !chosen || chosen.includes(bankAccountId)),
  };
}

function notesOf(
  covered: readonly DataCoverageAccount[],
  chosen: string[] | undefined,
  today: string,
  countedTo: string,
): ScopeNotes {
  const oldest = daysAfter(today, -MAX_DAYS_BEHIND);
  const counted = covered.filter(({bankAccountId}) => !chosen || chosen.includes(bankAccountId));
  const isCurrent = ({coveredThrough}: DataCoverageAccount) =>
    coveredThrough !== null && coveredThrough >= oldest;
  const current = counted.filter(isCurrent);
  const through = current.map(({coveredThrough}) => coveredThrough!).sort()[0];
  const behind =
    through !== undefined && through < countedTo
      ? current
          .filter(({coveredThrough}) => coveredThrough === through)
          .map(({bankAccountId}) => ({bankAccountId, coveredThrough: through}))
      : [];
  const late = idsOf(behind);
  return {
    chosen,
    behind,
    others: idsOf(counted).filter((id) => !late.includes(id)),
    outOfDate: counted.filter((account) => !isCurrent(account)),
  };
}

export function reachableNotes(
  covered: readonly DataCoverageAccount[],
  chosen: string[] | undefined,
  today: string,
  periodEnd = today,
) {
  const countedTo = periodEnd < today ? periodEnd : today;
  const reachable: ScopeNotes[] = [];
  const follow = (from: string[] | undefined) => {
    const notes = notesOf(covered, from, today, countedTo);
    reachable.push(notes);
    if (canLeaveOut(notes)) follow(notes.others);
  };
  follow(undefined);
  if (chosen) follow(chosen);
  return reachable;
}

export const startedInWindow = ({from, accounts}: DataCoverage): ReportScope['newAccounts'] =>
  accounts.flatMap(({bankAccountId, coveredFrom}) =>
    coveredFrom && coveredFrom > from ? [{bankAccountId, coveredFrom}] : [],
  );

type Names = (id: string) => string;
export type ListNames = (id: string) => string | undefined;

export type MissingRuns = ReportScope['missingDays'];
type MissingRun = MissingRuns[number];
type On = {today: string; on?: string};

const runLabel = ({from, to}: MissingRun, today: string) => wrappedRangeLabel(from, to, today);

function missingDaysWords(days: MissingRuns, names: Names, {on, today}: On) {
  const ids = [...new Set(idsOf(days))];
  const id = onlyItem(ids);
  const run = onlyItem(days);
  const who = id === undefined ? `${ids.length} accounts have` : `${names(id)} has`;
  const which = on ? wrappedRangeLabel(on, on, today) : 'some days';
  return `${who} no data for ${run ? runLabel(run, today) : which}`;
}

const listedMissingDays = (days: MissingRuns, names: ListNames, {on, today}: On): ListedAccount[] =>
  [...new Set(idsOf(days))].map((id) => ({
    id,
    name: names(id),
    detail: on
      ? undefined
      : days
          .filter(({bankAccountId}) => bankAccountId === id)
          .map((run) => runLabel(run, today))
          .join(', '),
  }));

export const missingOn = (days: MissingRuns, date: string) =>
  days.filter(({from, to}) => from <= date && date <= to);

export function reachableMissingDays(
  covered: readonly DataCoverageAccount[],
  reachable: ScopeNotes[],
  {start, end}: {start: string; end: string},
): MissingRuns[] {
  const missingIn = ({behind, others}: ScopeNotes) => {
    const ids = [...idsOf(behind), ...others];
    const through = behind[0]?.coveredThrough ?? end;
    const last = through < end ? through : end;
    return covered
      .filter(({bankAccountId}) => ids.includes(bankAccountId))
      .flatMap(({bankAccountId, ranges}) =>
        pairsOf(ranges).map(({before, item}) => {
          const from = daysAfter(before.to, 1);
          const to = daysAfter(item.from, -1);
          return {bankAccountId, from: from > start ? from : start, to: to < last ? to : last};
        }),
      )
      .filter(({from, to}) => from <= to);
  };
  return reachable.map(missingIn).filter((days) => days.length > 0);
}

type NewAccount = ReportScope['newAccounts'][number];

const firstDayOf = ({coveredFrom}: NewAccount, today: string) =>
  wrappedRangeLabel(coveredFrom, coveredFrom, today);

function newAccountsWords(accounts: NewAccount[], names: Names, today: string) {
  const only = onlyItem(accounts);
  return only
    ? `${names(only.bankAccountId)} counts from ${firstDayOf(only, today)}`
    : `${accounts.length} accounts count from a later date`;
}

const listedNewAccounts = (
  accounts: NewAccount[],
  names: ListNames,
  detailOf: (account: NewAccount) => string,
): ListedAccount[] =>
  accounts.map((account) => ({
    id: account.bankAccountId,
    name: names(account.bankAccountId),
    detail: detailOf(account),
  }));

export type PartlyCovered = {
  newAccounts?: NewAccount[];
  missingDays?: MissingRuns;
  on?: string;
};

export type CoverNote = {words: string; groups?: (names: ListNames) => ListedGroup[]};

export function coverNote(
  {newAccounts = [], missingDays = [], on}: PartlyCovered,
  names: Names,
  today: string,
): CoverNote | undefined {
  const missing = (listNames: ListNames) => listedMissingDays(missingDays, listNames, {on, today});
  if (newAccounts.length > 0 && missingDays.length > 0) {
    const ids = [...new Set([...idsOf(newAccounts), ...idsOf(missingDays)])];
    const id = onlyItem(ids);
    const who = id === undefined ? `${ids.length} accounts cover` : `${names(id)} covers`;
    return {
      words: `${who} only part of this period`,
      groups: (listNames) => [
        {
          title: 'Count from a later date',
          accounts: listedNewAccounts(newAccounts, listNames, (one) => firstDayOf(one, today)),
        },
        {title: 'No data for some days', accounts: missing(listNames)},
      ],
    };
  }
  if (newAccounts.length > 0)
    return {
      words: newAccountsWords(newAccounts, names, today),
      groups:
        newAccounts.length > 1
          ? (listNames) => [
              {
                accounts: listedNewAccounts(
                  newAccounts,
                  listNames,
                  (one) => `Counts from ${firstDayOf(one, today)}`,
                ),
              },
            ]
          : undefined,
    };
  if (missingDays.length === 0) return undefined;
  return {
    words: missingDaysWords(missingDays, names, {on, today}),
    groups: missingDays.length > 1 ? (listNames) => [{accounts: missing(listNames)}] : undefined,
  };
}

type StartedAccounts = Pick<ReportScope, 'bankAccountIds' | 'newAccounts' | 'outOfDate'>;

export function joinedAccounts({bankAccountIds, newAccounts, outOfDate}: StartedAccounts) {
  const [firstStart = ''] = newAccounts.map(({coveredFrom}) => coveredFrom).sort();
  const empty = outOfDate.filter(({coveredThrough}) => coveredThrough === null);
  const isEveryStartNew = newAccounts.length + empty.length === bankAccountIds.length;
  const dataStart = isEveryStartNew ? firstStart : '';
  return newAccounts.filter(({coveredFrom}) => coveredFrom > dataStart);
}

export const joinedInside = ({from, ...scope}: StartedAccounts & Pick<ReportScope, 'from'>) =>
  joinedAccounts({
    ...scope,
    newAccounts: scope.newAccounts.filter(({coveredFrom}) => from === null || coveredFrom > from),
  });

export function joinedDuring(
  covered: readonly DataCoverageAccount[],
  chosen: string[] | undefined,
  {start, end}: {start: string; end: string},
) {
  const counted = covered.filter(({bankAccountId}) => !chosen || chosen.includes(bankAccountId));
  return joinedAccounts({
    bankAccountIds: idsOf(counted),
    newAccounts: counted.flatMap(({bankAccountId, coveredFrom}) =>
      coveredFrom && coveredFrom > start && coveredFrom <= end
        ? [{bankAccountId, coveredFrom}]
        : [],
    ),
    outOfDate: counted.filter(({coveredThrough}) => coveredThrough === null),
  });
}

export type ListedAccount = {id: string; name: string | undefined; detail?: string};
export type ListedGroup = {
  title?: string;
  accounts: ListedAccount[];
  note?: string;
  action?: {label: string; spoken?: string; onPress: () => void};
};

const lastDayOf = ({coveredThrough}: HeldBack, today: string) =>
  wrappedRangeLabel(coveredThrough, coveredThrough, today);

export function missingDataTitle({behind, old, empty}: MissingData, names: Names, today: string) {
  const dated = [...behind, ...old];
  const all = [...dated, ...empty];
  const only = onlyItem(all);
  const missing = () => {
    if (dated.length === 0) return 'no data yet';
    return only && hasData(only) ? `no data after ${lastDayOf(only, today)}` : 'no recent data';
  };
  return only
    ? `${names(only.bankAccountId)} has ${missing()}`
    : `${all.length} accounts have ${missing()}`;
}

const LONG_NAME = 24;

export function leaveOutWords(
  behind: HeldBack[],
  names: ListNames,
): {label: string; spoken?: string} {
  const only = onlyItem(behind);
  if (!only) return {label: 'Leave them out'};
  const name = names(only.bankAccountId);
  if (name === undefined) return {label: 'Leave it out'};
  return name.length > LONG_NAME
    ? {label: 'Leave it out', spoken: `Leave it out, ${name}`}
    : {label: `Leave out ${name}`};
}

export function missingDataGroups(
  {behind, old, empty}: MissingData,
  names: ListNames,
  today: string,
  onLeaveOut?: () => void,
): ListedGroup[] {
  const named = ({bankAccountId}: OutOfDate) => ({id: bankAccountId, name: names(bankAccountId)});
  const dated = (account: HeldBack) => ({
    ...named(account),
    detail: `No data after ${lastDayOf(account, today)}`,
  });
  const groups: ListedGroup[] = [];
  const [late] = behind;
  if (late)
    groups.push({
      title: `Your totals stop at ${lastDayOf(late, today)}`,
      accounts: behind.map(dated),
      action: onLeaveOut && {...leaveOutWords(behind, names), onPress: onLeaveOut},
    });
  if (old.length > 0)
    groups.push({
      title: 'No data for over a month',
      accounts: old.map(dated),
      note:
        old.length > 1
          ? "These don't hold your totals back. Their older transactions still count."
          : "It doesn't hold your totals back. Its older transactions still count.",
    });
  if (empty.length > 0)
    groups.push({
      title: groups.length > 0 ? 'No data yet' : undefined,
      accounts: empty.map(named),
    });
  return groups;
}

export function chosenGroups(
  accounts: string[],
  {old, empty}: Pick<MissingData, 'old' | 'empty'>,
  names: ListNames,
  today: string,
): ListedGroup[] {
  const apart = idsOf([...old, ...empty]);
  const current = accounts.filter((id) => !apart.includes(id));
  const missing = missingDataGroups({behind: [], old, empty}, names, today);
  if (current.length === 0) return missing;
  return [
    {accounts: current.map((id) => ({id, name: names(id)}))},
    ...missing.map((group) => ({...group, title: group.title ?? 'No data yet'})),
  ];
}
