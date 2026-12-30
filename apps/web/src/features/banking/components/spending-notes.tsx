import type {ScopedSpendingPace} from '@wisp/contracts';

import {type Opener, useLeavePage} from '@/hooks/use-opener';

import {useAccountsLabel} from '../api/use-accounts-label';
import {type ScopeNotes, choiceAlone, shownNotes} from '../utils/scope-notes';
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
  const labelOf = useAccountsLabel();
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
          shown={counted ? shownNotes(counted.scope, chosen) : chosen && choiceAlone(chosen)}
          reachable={reachable}
          names={names}
          choice={{
            labelOf,
            onEdit: open,
            onLeaveOut: (rest) => scopeTo(rest, {part, name: 'leave-out'}),
            onShowAll: () => scopeTo(undefined, chip),
          }}
        />
      )}
    </AccountsChoice>
  );
}

const NO_NAMES = () => '';

export function ChoiceInForce({
  chosen,
  ...place
}: {
  part: string;
  allFocus: Opener;
  chosen: string[] | undefined;
}) {
  if (!chosen) return null;
  return (
    <div data-opener-part={place.part}>
      <SpendingNotes
        {...place}
        chosen={chosen}
        counted={undefined}
        reachable={[]}
        names={NO_NAMES}
      />
    </div>
  );
}
