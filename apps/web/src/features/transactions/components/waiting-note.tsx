import {Clock3, X} from 'lucide-react';

import {Button, InlineLink} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {IconButton} from '@/components/core/icon-button';
import {OpenMessage} from '@/components/core/open-message';
import {formatWaitingMeanwhile, formatWaitingNote} from '@/features/banking/utils/formatters';

import type {Waiting} from '../hooks/use-note-with-list';

type NoteProps = {waiting: Waiting; onShow?: () => void; onClose?: () => void};

function Note({waiting: {count, until}, onShow, onClose}: NoteProps) {
  return (
    <OpenMessage
      icon={<Clock3 aria-hidden />}
      className='mb-2 [&_:is(a,button)]:scroll-mt-(--group-top)'
      title={`${formatWaitingNote(count, until)}.`}
      detail={
        <>
          {formatWaitingMeanwhile(count)}.{' '}
          <InlineLink to='/settings/categorization'>AI allowance</InlineLink>
        </>
      }
      action={
        <>
          {onShow && (
            <Button variant='soft' onClick={onShow}>
              Show
            </Button>
          )}
          <IconButton label='Close' icon={<X />} onClick={onClose} />
        </>
      }
    />
  );
}

const longest = ({count}: Waiting): Waiting => ({
  count: 10 ** String(count).length,
  until: '2099-12-28',
});

export function WaitingNote({
  note,
  room,
  ...actions
}: Omit<NoteProps, 'waiting'> & {note: Waiting | null; room: Waiting | null}) {
  return (
    <HoldRoom room={room ? [<Note key='room' waiting={longest(room)} {...actions} />] : []}>
      {note && <Note waiting={note} {...actions} />}
    </HoldRoom>
  );
}
