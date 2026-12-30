import {Clock3} from 'lucide-react';
import {useRef} from 'react';

import {Button} from '@/components/core/button';
import {ChipLine} from '@/components/core/chip-line';
import {FilterChip} from '@/components/core/filter-chip';
import {HoldRoom} from '@/components/core/hold-room';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';

import type {ChipLabel} from '../utils/filter-label';
import {
  type MissingData,
  type ScopeNotes,
  leaveOutWords,
  missingDataGroups,
  missingDataOf,
  missingDataTitle,
} from '../utils/scope-notes';
import {AccountsButton} from './accounts-button';

export const CHOSEN_ACCOUNTS = 'chosen-accounts';

const TEXT_ROW = 'flex flex-wrap items-center gap-x-6 font-text';

type Choice = {
  labelOf: (accounts: string[]) => ChipLabel;
  onEdit: (opener: HTMLElement) => void;
  onLeaveOut: (rest: string[]) => void;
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
  return (
    <>
      {notes.chosen && choice && <ChosenAccounts {...choice} accounts={notes.chosen} live={live} />}
      {missing && (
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

function ChosenAccounts({
  accounts,
  labelOf,
  onEdit,
  onShowAll,
  live,
}: Omit<Choice, 'onLeaveOut'> & {accounts: string[]; live: boolean}) {
  const {label, full} = labelOf(accounts);
  const chips = useRef<HTMLDivElement>(null);
  return (
    <div
      data-stands
      role='group'
      aria-label='Filters in force'
      className='flex min-h-control items-center'
    >
      <ChipLine settings={{accounts: full}} chipsRef={chips}>
        <FilterChip
          label={label}
          spoken={full}
          name='account'
          openerName={live ? CHOSEN_ACCOUNTS : undefined}
          onEdit={({currentTarget}) => onEdit(currentTarget)}
          onRemove={onShowAll}
        />
      </ChipLine>
    </div>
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
