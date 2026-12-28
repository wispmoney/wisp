import {type MissingRuns, listedMissingDays, missingDaysWords} from '../utils/scope-notes';
import {AccountsButton} from './accounts-button';

export function MissingDays({
  days,
  on,
  names,
  today,
  opens = true,
}: {
  days: MissingRuns;
  on?: string;
  names: (id: string) => string;
  today?: string;
  opens?: boolean;
}) {
  const words = missingDaysWords(days, names, {on, today});
  if (days.length === 1 || !opens) return words;
  return (
    <span className='inline-flex max-w-full items-center pointer-coarse:min-h-link'>
      <AccountsButton
        height='line'
        title={words}
        names={names}
        groups={(listNames) => [{accounts: listedMissingDays(days, listNames, {on, today})}]}
      />
    </span>
  );
}
