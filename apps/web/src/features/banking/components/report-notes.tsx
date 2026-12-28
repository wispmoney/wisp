import type {LinkComponentProps} from '@tanstack/react-router';
import type {ReportScope} from '@wisp/contracts';
import {Clock3} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {Layer} from '@/components/core/layer';
import {cn} from '@/utils/cn';
import {dayLabel} from '@/utils/day-labels';
import {opensNewTab} from '@/utils/opens-new-tab';

import {
  type NoteLine,
  type ScopeNotes,
  missingDaysNote,
  newAccountNote,
  noteLines,
} from '../utils/scope-notes';

const TEXT_ROW = 'flex flex-wrap items-center gap-x-4 font-text';
const LINE = 'min-h-control content-center font-text text-control text-ink-quiet';

type NotesProps = {
  notes: ScopeNotes;
  names: (id: string) => string;
  onLeaveOut: (rest: string[]) => void;
  showAll: Pick<LinkComponentProps<'a'>, 'to' | 'search'>;
  onShowAll: () => void;
};

function Notes({notes, names, onLeaveOut, showAll, onShowAll, live}: NotesProps & {live: boolean}) {
  const {through, behind, others} = notes;
  const behindNames = behind.map(names).join(' and ');
  const line = (note: NoteLine) => {
    switch (note.kind) {
      case 'chosen':
        return (
          <p
            key='chosen'
            data-testid={live ? 'scope-band' : undefined}
            className={cn(TEXT_ROW, 'min-h-control text-control text-ink-soft')}
          >
            <span className='min-w-0 wrap-anywhere'>{note.accounts.map(names).join(', ')}</span>{' '}
            <TextLink
              {...showAll}
              data-report-opener={live ? 'show-all' : undefined}
              onClick={(event) => {
                if (opensNewTab(event)) return;
                event.preventDefault();
                onShowAll();
              }}
            >
              Show all accounts
            </TextLink>
          </p>
        );
      case 'behind':
        return (
          <p
            key='behind'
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
              data-report-opener={live ? 'leave-out' : undefined}
              onClick={() => onLeaveOut(others)}
            >
              Leave out {behindNames}
            </Button>
          </p>
        );
      case 'out-of-date': {
        const {bankAccountId, coveredThrough} = note.account;
        return (
          <p key={bankAccountId} data-testid={live ? 'out-of-date' : undefined} className={LINE}>
            {coveredThrough
              ? `${names(bankAccountId)} has no data after ${dayLabel(coveredThrough)}. Its transactions still count.`
              : `${names(bankAccountId)} has no data yet.`}
          </p>
        );
      }
      case 'no-data':
        return (
          <NoDataLine key='no-data' names={[...note.accounts.map(names)].sort()} live={live} />
        );
    }
  };
  return noteLines(notes).map(line);
}

function NoDataLine({names, live}: {names: string[]; live: boolean}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const title = `${names.length} accounts have no data yet`;
  return (
    <p data-testid={live ? 'no-data-yet' : undefined} className={LINE}>
      <Button ref={button} variant='text' aria-haspopup='dialog' onClick={() => setOpen(true)}>
        {title}.
      </Button>
      {live && (
        <Layer
          open={open}
          title={title}
          onClose={() => setOpen(false)}
          opener={() => button.current}
        >
          <ul className='flex flex-col gap-3 text-copy text-ink-soft'>
            {names.map((name, index) => (
              <li key={index} className='wrap-anywhere'>
                {name}
              </li>
            ))}
          </ul>
        </Layer>
      )}
    </p>
  );
}

export function ReportNotes({
  shown,
  reachable,
  ...rest
}: Omit<NotesProps, 'notes'> & {shown: ScopeNotes | undefined; reachable: ScopeNotes[]}) {
  return (
    <HoldRoom
      room={reachable.map((notes, i) => (
        <Notes key={i} notes={notes} live={false} {...rest} />
      ))}
    >
      {shown && <Notes notes={shown} live {...rest} />}
    </HoldRoom>
  );
}

export function CoverageNotes({
  missingDays,
  newAccounts,
  names,
}: Pick<ReportScope, 'missingDays' | 'newAccounts'> & Pick<NotesProps, 'names'>) {
  return (
    <>
      {missingDays.map((run) => (
        <p key={`${run.bankAccountId}-${run.from}`} className={LINE}>
          {missingDaysNote(run, names)}
        </p>
      ))}
      {newAccounts.map((account) => (
        <p key={account.bankAccountId} className={LINE}>
          {newAccountNote(account, names)}
        </p>
      ))}
    </>
  );
}
