import type {LinkComponentProps} from '@tanstack/react-router';
import {Clock3} from 'lucide-react';

import {Button, TextLink} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';
import {opensNewTab} from '@/utils/opens-new-tab';

import {
  type MissingData,
  type ScopeNotes,
  chosenGroups,
  leaveOutWords,
  missingDataGroups,
  missingDataOf,
  missingDataTitle,
} from '../utils/scope-notes';
import {AccountsButton} from './accounts-button';

const TEXT_ROW = 'flex flex-wrap items-center gap-x-6 font-text';

type Choice = {
  onLeaveOut: (rest: string[]) => void;
  showAll: Pick<LinkComponentProps<'a'>, 'to' | 'search'>;
  onShowAll: () => void;
};

type NotesProps = {
  notes: ScopeNotes;
  names: (id: string) => string;
  choice?: Choice;
  live: boolean;
};

function Notes({notes, names, choice, live}: NotesProps) {
  const missing = missingDataOf(notes);
  const isInList = (notes.chosen?.length ?? 0) > 1 && missing?.behind.length === 0;
  return (
    <>
      {notes.chosen && choice && (
        <ChosenLine
          accounts={notes.chosen}
          missing={isInList ? missing : undefined}
          names={names}
          live={live}
          {...choice}
        />
      )}
      {missing && !isInList && (
        <MissingLine
          missing={missing}
          names={names}
          onLeaveOut={choice && (() => choice.onLeaveOut(notes.others))}
          live={live}
        />
      )}
    </>
  );
}

function ChosenLine({
  accounts,
  missing = {old: [], empty: []},
  names,
  showAll,
  onShowAll,
  live,
}: Pick<NotesProps, 'names' | 'live'> &
  Omit<Choice, 'onLeaveOut'> & {
    accounts: string[];
    missing?: Pick<MissingData, 'old' | 'empty'>;
  }) {
  const today = useLocalDate();
  return (
    <p className={cn(TEXT_ROW, 'min-h-control text-control text-ink-soft')}>
      {accounts.length > 1 ? (
        <AccountsButton
          title={`${accounts.length} accounts chosen`}
          names={names}
          groups={(listNames) => chosenGroups(accounts, missing, listNames, today)}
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
  ...rest
}: Pick<NotesProps, 'names' | 'choice'> & {
  shown: ScopeNotes | undefined;
  reachable: ScopeNotes[];
}) {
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
