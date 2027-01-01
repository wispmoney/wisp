import {useQuery} from '@tanstack/react-query';
import type {ReportScope} from '@wisp/contracts';

import {HoldRoom} from '@/components/core/hold-room';
import {useLocalDate} from '@/hooks/use-local-date';

import {dataCoverageQueryOptions} from '../api/data-coverage';
import {useAccountNames} from '../api/use-account-names';
import {namesFrom} from '../api/use-spending-notes';
import {joinedDuring} from '../utils/scope-notes';
import {CoverNote} from './cover-note';

export function LineStarts({
  started,
  chosen,
  start,
  end,
}: {
  started: ReportScope['newAccounts'] | undefined;
  chosen?: string[];
  start: string;
  end: string;
}) {
  const today = useLocalDate();
  const names = namesFrom(useAccountNames());
  const {data: coverage} = useQuery(dataCoverageQueryOptions(today));
  const awaited = started
    ? []
    : joinedDuring(coverage?.accounts ?? [], chosen, {start, end}, today);
  const noteOn = (newAccounts: ReportScope['newAccounts'], opens: boolean) =>
    newAccounts.length > 0 && (
      <p className='min-h-control content-center py-2 font-text text-control text-pretty wrap-anywhere text-ink-quiet'>
        <CoverNote newAccounts={newAccounts} names={names} opens={opens} />
      </p>
    );
  return <HoldRoom room={[noteOn(awaited, false)]}>{started && noteOn(started, true)}</HoldRoom>;
}
