import {useSearch} from '@tanstack/react-router';

import {AllRecurring} from '@/features/upcoming/components/all-recurring';
import {useRecurringLists} from '@/features/upcoming/hooks/use-recurring-lists';
import {recurringSearchSchema} from '@/features/upcoming/types/recurring-search';
import {useChangePage} from '@/hooks/use-change-page';

import {type DetailsContentProps, InDetailsSlot} from './details-frame';
import {useLeftDetails} from './use-left-details';

export function AllRecurringContent({slot, headerRef, onBack, onOpen}: DetailsContentProps) {
  const kept = useLeftDetails();
  const {view = 'all', month} = recurringSearchSchema.parse(useSearch({strict: false}));
  const changePage = useChangePage<'/upcoming/'>();
  const {accepted, recalculating, failure, today} = useRecurringLists();
  return (
    <InDetailsSlot
      slot={slot}
      headerRef={headerRef}
      header={{title: 'All recurring', onBack}}
      kept={kept}
    >
      <AllRecurring
        view={view}
        month={month}
        lists={recalculating ? undefined : accepted}
        failure={failure}
        today={today}
        onShow={(next) =>
          void changePage({
            replace: true,
            resetScroll: false,
            search: (previous) => ({...previous, ...next}),
            state: ({details}) => ({details}),
          })
        }
        rows={{
          openKey: null,
          onOpen: (key) => onOpen({kind: 'recurring', id: key}, kept.left()),
        }}
      />
    </InDetailsSlot>
  );
}
