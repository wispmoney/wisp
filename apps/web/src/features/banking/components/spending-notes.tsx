import type {ScopedSpendingPace} from '@wisp/contracts';

import {useAccountsLabel} from '../api/use-accounts-label';
import {useScopeTo} from '../hooks/use-scope-to';
import {type ScopeNotes, shownNotes} from '../utils/scope-notes';
import {AccountsChip, ChipPlace} from './accounts-in-force';
import {ReportNotes} from './report-notes';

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
  const scopeTo = useScopeTo(part);
  const labelOf = useAccountsLabel();
  return (
    <ReportNotes
      chip={{
        place: <ChipPlace />,
        room: (accounts) => <AccountsChip {...labelOf(accounts)} />,
      }}
      shown={counted && shownNotes(counted.scope, chosen)}
      reachable={reachable}
      names={names}
      onLeaveOut={(rest) => scopeTo(rest, {from: {part, name: 'leave-out'}})}
    />
  );
}
