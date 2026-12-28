import type {ReportScope} from '@wisp/contracts';

import {missingDayTitle, missingDaysNotes} from '../utils/scope-notes';
import {AccountsButton} from './accounts-button';

export function MissingDay({
  missingDays,
  on,
  names,
}: {
  missingDays: ReportScope['missingDays'];
  on: string;
  names: (id: string) => string;
}) {
  if (missingDays.length === 1) return missingDaysNotes(missingDays, names);
  const accounts = missingDays.map(({bankAccountId}) => ({
    id: bankAccountId,
    name: names(bankAccountId),
  }));
  return (
    <span className='inline-flex max-w-full items-center pointer-coarse:min-h-link'>
      <AccountsButton
        height='line'
        title={missingDayTitle(missingDays, on)}
        groups={[{accounts}]}
      />
    </span>
  );
}
