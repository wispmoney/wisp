import type {LinkComponentProps} from '@tanstack/react-router';
import {Clock3} from 'lucide-react';

import {Button, TextLink} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {useWide} from '@/components/core/use-wide';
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
import {AccountsButton} from './accounts-button';

const TEXT_ROW = 'flex flex-wrap items-center gap-x-6 font-text';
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
      {accounts.length > 1 ? (
        <AccountsButton
          title={`${accounts.length} accounts chosen`}
          accounts={accounts.map((id) => ({id, name: names(id)}))}
          live={live}
        />
      ) : (
        <span className='min-w-0 wrap-anywhere'>{accounts.map(names)}</span>
      )}{' '}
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
  const wide = useWide();
  const {title, effect, leaveOut} = missingDataWords(note, names, today);
  const isInList = note.accounts.length > 1 && !wide;
  const words = effect === undefined || isInList ? title : `${title}.`;
  const opener = live ? 'leave-out' : undefined;
  const leave =
    leaveOut === undefined ? undefined : {label: leaveOut, onPress: () => onLeaveOut(others)};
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
            <AccountsButton
              title={title}
              accounts={listedAccounts(note, names, today)}
              bleeds={effect && !isInList ? 'words' : undefined}
              live={live}
              {...(isInList && {
                note: effect,
                action: leave,
                'data-report-opener': leave && opener,
              })}
            >
              {words}
            </AccountsButton>
          ) : (
            <span className='min-w-0'>{words}</span>
          )}
          {effect && !isInList && (
            <>
              {' '}
              <span className='min-w-0'>{effect}</span>
            </>
          )}
        </span>
      </span>
      {leave && !isInList && (
        <>
          {' '}
          <Button variant='text' data-report-opener={opener} onClick={leave.onPress}>
            {leave.label}
          </Button>
        </>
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
