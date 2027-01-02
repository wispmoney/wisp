import {useQuery} from '@tanstack/react-query';

import {HoldRoom} from '@/components/core/hold-room';
import {useLocalDate} from '@/hooks/use-local-date';

import {dataCoverageQueryOptions} from '../api/data-coverage';
import {useAccountNames} from '../api/use-account-names';
import {namesFrom} from '../api/use-spending-notes';
import {balanceStarts, startedIn} from '../utils/balance-starts';
import {CoverNote} from './cover-note';
import {LineNote} from './line-note';

export function LineStarts({drawnFrom, ranges}: {drawnFrom: string | undefined; ranges: string[]}) {
  const today = useLocalDate();
  const names = namesFrom(useAccountNames());
  const {data: coverage} = useQuery(dataCoverageQueryOptions(today));
  const starts = balanceStarts(coverage?.accounts ?? []);
  const noteFrom = (start: string) => {
    const newAccounts = startedIn(starts, {start, end: today});
    return (
      newAccounts.length > 0 && (
        <LineNote key={start}>
          <CoverNote newAccounts={newAccounts} names={names} />
        </LineNote>
      )
    );
  };
  return <HoldRoom room={ranges.map(noteFrom)}>{drawnFrom && noteFrom(drawnFrom)}</HoldRoom>;
}
