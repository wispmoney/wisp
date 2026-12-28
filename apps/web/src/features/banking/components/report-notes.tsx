import type {LinkComponentProps} from '@tanstack/react-router';
import {Clock3} from 'lucide-react';
import {type ReactNode, useRef, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {Layer} from '@/components/core/layer';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';
import {opensNewTab} from '@/utils/opens-new-tab';

import {
  type MissingDataLine,
  type ScopeNotes,
  listedAccounts,
  missingDataWords,
  noteLines,
} from '../utils/scope-notes';

const TEXT_ROW = 'flex flex-wrap items-center gap-x-4 font-text';
const LINE_IDS = {
  behind: 'held-back',
  'out-of-date': 'out-of-date',
  'no-data': 'no-data-yet',
  mixed: 'no-recent-data',
} as const;

type NotesProps = {
  notes: ScopeNotes;
  names: (id: string) => string;
  onLeaveOut: (rest: string[]) => void;
  showAll: Pick<LinkComponentProps<'a'>, 'to' | 'search'>;
  onShowAll: () => void;
};

type LiveProps = {live: boolean};

function Notes({notes, live, ...rest}: NotesProps & LiveProps) {
  return noteLines(notes).map((note) =>
    note.kind === 'chosen' ? (
      <ChosenLine key='chosen' accounts={note.accounts} live={live} {...rest} />
    ) : (
      <MissingLine key={note.kind} note={note} others={notes.others} live={live} {...rest} />
    ),
  );
}

function ChosenLine({
  accounts,
  names,
  showAll,
  onShowAll,
  live,
}: Pick<NotesProps, 'names' | 'showAll' | 'onShowAll'> & LiveProps & {accounts: string[]}) {
  return (
    <p
      data-testid={live ? 'scope-band' : undefined}
      className={cn(TEXT_ROW, 'min-h-control text-control text-ink-soft')}
    >
      <span className='min-w-0 wrap-anywhere'>{accounts.map(names).join(', ')}</span>{' '}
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
}

function MissingLine({
  note,
  others,
  names,
  onLeaveOut,
  live,
}: Pick<NotesProps, 'names' | 'onLeaveOut'> &
  LiveProps & {note: MissingDataLine; others: string[]}) {
  const today = useLocalDate();
  const {title, effect, leaveOut} = missingDataWords(note, names, today);
  const words = effect === undefined ? title : `${title}.`;
  return (
    <p
      data-testid={live ? LINE_IDS[note.kind] : undefined}
      className={cn(
        TEXT_ROW,
        'min-h-control text-control',
        leaveOut ? 'text-negative' : 'text-ink-quiet',
      )}
    >
      <span className='inline-flex min-w-0 items-center gap-1.5 wrap-anywhere'>
        {leaveOut && <Clock3 aria-hidden className='size-3.75 shrink-0 icon-stroke' />}
        <span className='flex min-w-0 flex-wrap items-center gap-x-1'>
          {note.accounts.length > 1 ? (
            <AccountsButton title={title} words={words} live={live}>
              {listedAccounts(note, names, today).map(({id, name, last}) => (
                <li key={id} className='wrap-anywhere'>
                  {name}
                  {last && <span className='block text-detail text-ink-quiet'>{last}</span>}
                </li>
              ))}
            </AccountsButton>
          ) : (
            <span className='min-w-0'>{words}</span>
          )}
          {effect && (
            <>
              {' '}
              <span className='min-w-0'>{effect}</span>
            </>
          )}
        </span>
      </span>
      {leaveOut && (
        <>
          {' '}
          <Button
            variant='text'
            data-report-opener={live ? 'leave-out' : undefined}
            onClick={() => onLeaveOut(others)}
          >
            {leaveOut}
          </Button>
        </>
      )}
    </p>
  );
}

function AccountsButton({
  title,
  words,
  live,
  children,
}: LiveProps & {title: string; words: string; children: ReactNode}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button ref={button} variant='text' aria-haspopup='dialog' onClick={() => setOpen(true)}>
        {words}
      </Button>
      {live && (
        <Layer
          open={open}
          title={title}
          onClose={() => setOpen(false)}
          opener={() => button.current}
        >
          <ul className='flex flex-col gap-3 text-copy text-ink-soft'>{children}</ul>
        </Layer>
      )}
    </>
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
