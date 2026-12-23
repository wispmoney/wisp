import {Clock3} from 'lucide-react';

import {Button, TextLink} from '@/components/core/button';
import {cn} from '@/utils/cn';

import {type ScopeNotes, canLeaveOut} from '../utils/scope-notes';
import {dayLabel} from '../utils/spending-words';

export const TEXT_ROW = 'flex flex-wrap items-center gap-x-4 font-text';

type NotesProps = {
  notes: ScopeNotes;
  names: (id: string) => string;
  onLeaveOut: (rest: string[]) => void;
  onShowAll: () => void;
};

const opensNewTab = (event: React.MouseEvent) =>
  event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

function Notes({notes, names, onLeaveOut, onShowAll, live}: NotesProps & {live: boolean}) {
  const {chosen, through, behind, others, outOfDate} = notes;
  const behindNames = behind.map(names).join(' and ');
  return (
    <>
      {chosen && (
        <p
          data-testid={live ? 'scope-band' : undefined}
          className={cn(TEXT_ROW, 'min-h-control text-control text-ink-soft')}
        >
          <span className='min-w-0 wrap-anywhere'>{chosen.map(names).join(', ')}</span>{' '}
          <TextLink
            to='/'
            search={(previous) => ({period: previous.period})}
            data-home-focus={live ? 'show-all' : undefined}
            onClick={(event) => {
              if (opensNewTab(event)) return;
              event.preventDefault();
              onShowAll();
            }}
          >
            Show all accounts
          </TextLink>
        </p>
      )}
      {canLeaveOut(notes) && (
        <p
          data-testid={live ? 'held-back' : undefined}
          className={cn(TEXT_ROW, 'min-h-control text-control text-negative')}
        >
          <span className='inline-flex min-w-0 items-center gap-1.5 wrap-anywhere'>
            <Clock3 aria-hidden className='size-3.75 shrink-0 icon-stroke' />
            {behindNames} {behind.length > 1 ? 'have' : 'has'} no data after{' '}
            {through ? dayLabel(through) : 'this month started'}
          </span>{' '}
          <Button
            variant='text'
            data-home-focus={live ? 'leave-out' : undefined}
            onClick={() => onLeaveOut(others)}
          >
            Leave out {behindNames}
          </Button>
        </p>
      )}
      {outOfDate.map(({bankAccountId, coveredThrough}) => (
        <p
          key={bankAccountId}
          data-testid={live ? 'out-of-date' : undefined}
          className='min-h-control content-center font-text text-control text-ink-quiet'
        >
          {coveredThrough
            ? `${names(bankAccountId)} has no data after ${dayLabel(coveredThrough)}. Its transactions still count.`
            : `${names(bankAccountId)} has no data yet.`}
        </p>
      ))}
    </>
  );
}

export function SpendingNotes({
  shown,
  reachable,
  ...rest
}: Omit<NotesProps, 'notes'> & {shown: ScopeNotes | undefined; reachable: ScopeNotes[]}) {
  return (
    <div className='grid grid-cols-1 *:col-start-1 *:row-start-1'>
      {shown && (
        <div>
          <Notes notes={shown} live {...rest} />
        </div>
      )}
      {reachable.map((notes, i) => (
        <div key={i} aria-hidden className='invisible'>
          <Notes notes={notes} live={false} {...rest} />
        </div>
      ))}
    </div>
  );
}
