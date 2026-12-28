import {useQuery} from '@tanstack/react-query';
import type {ReportScope} from '@wisp/contracts';

import {HoldRoom} from '@/components/core/hold-room';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {
  type ScopeNotes,
  heldBackNote,
  reachableNotes,
  shownNotes,
} from '@/features/banking/utils/scope-notes';
import {useLocalDate} from '@/hooks/use-local-date';

const LINE = 'min-h-control content-center font-text text-control wrap-anywhere text-ink-quiet';

export function HeldBackLine({
  scope,
  isOfOneAccount = false,
}: {
  scope: ReportScope | undefined;
  isOfOneAccount?: boolean;
}) {
  const today = useLocalDate();
  const names = useAccountNames();
  const {data: coverage} = useQuery(dataCoverageQueryOptions(today));
  const said = (notes: ScopeNotes) =>
    heldBackNote(notes, (id) => names.get(id) ?? 'An account', today, {isOfOneAccount});
  const expected = said(reachableNotes(coverage?.accounts ?? [], undefined, today)[0]);
  const note = scope && said(shownNotes(scope, null, undefined));
  return (
    <HoldRoom
      room={[
        expected && (
          <p key='expected' className={LINE}>
            {expected}
          </p>
        ),
      ]}
    >
      {note && <p className={LINE}>{note}</p>}
    </HoldRoom>
  );
}
