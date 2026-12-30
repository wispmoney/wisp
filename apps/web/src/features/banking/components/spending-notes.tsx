import type {ScopedSpendingPace} from '@wisp/contracts';

import {type Opener, useLeavePage} from '@/hooks/use-opener';

import {useActiveBankAccounts} from '../api/use-active-bank-accounts';
import {accountsLabel} from '../utils/filter-label';
import {type ScopeNotes, shownNotes} from '../utils/scope-notes';
import {AccountsChoice} from './accounts-choice';
import {CHOSEN_ACCOUNTS, ReportNotes} from './report-notes';

const forAccounts =
  (accounts: string[] | undefined) =>
  <Search extends object>(search: Search) => ({...search, accounts, day: undefined});

export function SpendingNotes({
  part,
  allFocus,
  counted,
  reachable,
  chosen,
  names,
}: {
  part: string;
  allFocus: Opener;
  counted: ScopedSpendingPace | undefined;
  reachable: ScopeNotes[];
  chosen: string[] | undefined;
  names: (id: string) => string;
}) {
  const leave = useLeavePage();
  const {accounts} = useActiveBankAccounts();
  const chip = {part, name: CHOSEN_ACCOUNTS};
  const scopeTo = (next: string[] | undefined, from: Opener) =>
    leave(from, {
      to: '.',
      search: forAccounts(next),
      state: {opener: next ? chip : allFocus},
      resetScroll: false,
    });
  return (
    <AccountsChoice chosen={chosen} onChoose={(next) => scopeTo(next, chip)}>
      {(open) => (
        <ReportNotes
          shown={counted && shownNotes(counted.scope, chosen)}
          reachable={reachable}
          names={names}
          choice={{
            labelOf: (ids) => accountsLabel(ids, accounts),
            onEdit: open,
            onLeaveOut: (rest) => scopeTo(rest, {part, name: 'leave-out'}),
            onShowAll: () => scopeTo(undefined, chip),
          }}
        />
      )}
    </AccountsChoice>
  );
}
