import {useQuery} from '@tanstack/react-query';
import type {ReportScope} from '@wisp/contracts';

import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {namesFrom} from '@/features/banking/api/use-spending-notes';
import {ReportNotes} from '@/features/banking/components/report-notes';
import {reachableNotes, shownNotes} from '@/features/banking/utils/scope-notes';
import {useLocalDate} from '@/hooks/use-local-date';

export function TotalNotes({scope}: {scope: ReportScope | undefined}) {
  const today = useLocalDate();
  const names = useAccountNames();
  const {data: coverage} = useQuery(dataCoverageQueryOptions(today));
  return (
    <ReportNotes
      names={namesFrom(names)}
      shown={scope && shownNotes(scope, undefined)}
      reachable={reachableNotes(coverage?.accounts ?? [], undefined, today).slice(0, 1)}
    />
  );
}
