import type {ReportScope} from '@wisp/contracts';

import {missingDayTitle} from '../utils/scope-notes';
import {AccountsButton} from './accounts-button';

export function MissingDay({
  days,
  on,
  names,
  live,
}: {
  days: ReportScope['missingDays'];
  on: string;
  names: (id: string) => string;
  live?: boolean;
}) {
  const accounts = days.map(({bankAccountId}) => ({
    id: bankAccountId,
    name: names(bankAccountId),
  }));
  return (
    <span className='inline-flex max-w-full items-center pointer-coarse:min-h-link'>
      <AccountsButton
        height='line'
        title={missingDayTitle(days, on)}
        groups={[{accounts}]}
        live={live}
      />
    </span>
  );
}
