import {Clock3} from 'lucide-react';
import {Fragment, type ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';

import {
  type MissingData,
  type ScopeNotes,
  leaveOutWords,
  missingDataGroups,
  missingDataOf,
  missingDataTitle,
} from '../utils/scope-notes';
import {AccountsButton} from './accounts-button';

const TEXT_ROW = 'flex flex-wrap items-center gap-x-6 font-text';

type NotesProps = {
  notes: ScopeNotes;
  names: (id: string) => string;
  onLeaveOut?: (rest: string[]) => void;
  live: boolean;
};

function Notes({notes, onLeaveOut, ...rest}: NotesProps) {
  const missing = missingDataOf(notes);
  return (
    missing && (
      <MissingLine
        missing={missing}
        onLeaveOut={onLeaveOut && (() => onLeaveOut(notes.others))}
        {...rest}
      />
    )
  );
}

function MissingLine({
  missing,
  names,
  onLeaveOut,
  live,
}: Pick<NotesProps, 'names' | 'live'> & {missing: MissingData; onLeaveOut?: () => void}) {
  const today = useLocalDate();
  const {behind, old, empty} = missing;
  const title = missingDataTitle(missing, names, today);
  const isHeldBack = behind.length > 0;
  const opener = live && isHeldBack && onLeaveOut ? 'leave-out' : undefined;
  const leaveOut = isHeldBack && onLeaveOut && leaveOutWords(behind, names);
  const isOne = behind.length + old.length + empty.length === 1;
  return (
    <p
      className={cn(
        TEXT_ROW,
        'min-h-control text-control',
        isHeldBack ? 'text-attention' : 'text-ink-quiet',
      )}
    >
      <span className='inline-flex min-w-0 items-center gap-1.5 wrap-anywhere'>
        {isHeldBack && <Clock3 aria-hidden className='size-3.75 shrink-0 icon-stroke' />}
        {isOne ? (
          <span className='min-w-0'>{title}</span>
        ) : (
          <AccountsButton
            title={title}
            names={names}
            groups={(listNames) => missingDataGroups(missing, listNames, today, onLeaveOut)}
            live={live}
            data-report-opener={opener}
          />
        )}
      </span>
      {isOne && leaveOut && (
        <>
          {' '}
          <Button
            variant='text'
            aria-label={leaveOut.spoken}
            data-report-opener={opener}
            onClick={onLeaveOut}
          >
            {leaveOut.label}
          </Button>
        </>
      )}
    </p>
  );
}

export function ReportNotes({
  shown,
  reachable,
  chip,
  ...rest
}: Pick<NotesProps, 'names' | 'onLeaveOut'> & {
  shown: ScopeNotes | undefined;
  reachable: ScopeNotes[];
  chip?: {place: ReactNode; room: (accounts: string[]) => ReactNode};
}) {
  return (
    <HoldRoom
      room={reachable.map((notes, i) => (
        <Fragment key={i}>
          {notes.chosen && chip?.room(notes.chosen)}
          <Notes notes={notes} live={false} {...rest} />
        </Fragment>
      ))}
    >
      {chip?.place}
      {shown && <Notes notes={shown} live {...rest} />}
    </HoldRoom>
  );
}
