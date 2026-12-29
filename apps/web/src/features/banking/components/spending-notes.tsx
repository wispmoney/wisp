import type {ScopedSpendingPace} from '@wisp/contracts';

import {useLeavePage} from '@/hooks/use-opener';

import {type ScopeNotes, shownNotes} from '../utils/scope-notes';
import {ReportNotes} from './report-notes';

type NoteOpener = 'leave-out' | 'show-all';

const forAccounts =
  (accounts: string[] | undefined) =>
  <Search extends object>(search: Search) => ({...search, accounts, day: undefined});

export function SpendingNotes({
  part,
  counted,
  reachable,
  chosen,
  names,
}: {
  part: string;
  counted: ScopedSpendingPace | undefined;
  reachable: ScopeNotes[];
  chosen: string[] | undefined;
  names: (id: string) => string;
}) {
  const leave = useLeavePage();
  const scopeTo = (accounts: string[] | undefined, from: NoteOpener, to: NoteOpener) =>
    leave(
      {part, name: from},
      {
        to: '.',
        search: forAccounts(accounts),
        state: {opener: {part, name: to}},
        resetScroll: false,
      },
    );
  return (
    <ReportNotes
      shown={counted && shownNotes(counted.scope, chosen)}
      reachable={reachable}
      names={names}
      choice={{
        onLeaveOut: (rest) => scopeTo(rest, 'leave-out', 'show-all'),
        showAll: {to: '.', search: forAccounts(undefined)},
        onShowAll: () => scopeTo(undefined, 'show-all', 'leave-out'),
      }}
    />
  );
}
