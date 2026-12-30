import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {MESSAGE_KINDS, type MessageKind} from './message-kinds';

export type FormMessageContent = {
  kind: MessageKind;
  title?: string;
  text: ReactNode;
  action?: ReactNode;
};

function Words({kind, title, text, action}: FormMessageContent) {
  const {icon: Icon, tone, level} = MESSAGE_KINDS[kind];
  return (
    <span className='flex gap-2'>
      <span className={cn('flex h-[1lh] shrink-0 items-center [&_svg]:size-4', tone)}>
        <Icon aria-hidden className={cn('icon-stroke', level)} />
      </span>
      <span className='min-w-0 flex-1 text-pretty wrap-anywhere'>
        {title && <span className={cn('block font-medium', tone)}>{title}</span>}
        <span className={cn('block', !title && kind === 'failure' && tone)}>{text}</span>
        {action && <span className='flex flex-wrap gap-x-6'>{action}</span>}
      </span>
    </span>
  );
}

export function FormMessage({
  id,
  message,
  room = [],
}: {
  id?: string;
  message: FormMessageContent | null;
  room?: readonly string[];
}) {
  const isFailure = message?.kind === 'failure';
  return (
    <div
      id={id}
      data-form-message
      data-failed={message ? true : undefined}
      className='grid min-h-8 grid-cols-1 items-center py-1.5 font-text text-detail text-ink-soft *:col-start-1 *:row-start-1'
    >
      <div role='alert'>{isFailure && <Words {...message} />}</div>
      <div role='status'>{message && !isFailure && <Words {...message} />}</div>
      {room.map((words) => (
        <div key={words} aria-hidden className='invisible'>
          <Words
            kind='failure'
            text={<span data-words={words} className='after:content-[attr(data-words)]' />}
          />
        </div>
      ))}
    </div>
  );
}
