import {CircleAlert, Info, TriangleAlert} from 'lucide-react';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

const KINDS = {
  failure: {icon: CircleAlert, tone: 'text-negative'},
  warning: {icon: TriangleAlert, tone: 'text-attention'},
  info: {icon: Info, tone: 'text-ink-quiet'},
} as const;

export type FormMessageContent = {
  kind: keyof typeof KINDS;
  title?: string;
  text: ReactNode;
  action?: ReactNode;
};

type FormMessageProps = {
  message: FormMessageContent | null;
  room?: readonly FormMessageContent[];
  'data-sample'?: string;
};

function Words({kind, title, text, action}: FormMessageContent) {
  const {icon: Icon, tone} = KINDS[kind];
  return (
    <span className='flex gap-2'>
      <span className={cn('flex h-[1lh] shrink-0 items-center [&_svg]:size-4', tone)}>
        <Icon aria-hidden className='icon-stroke' />
      </span>
      <span className='min-w-0 flex-1 text-pretty wrap-anywhere'>
        {title && <span className={cn('block font-medium', tone)}>{title}</span>}
        <span className={cn('block', !title && kind === 'failure' && tone)}>{text}</span>
        {action && <span className='flex flex-wrap gap-x-6'>{action}</span>}
      </span>
    </span>
  );
}

export function FormMessage({message, room = [], ...data}: FormMessageProps) {
  const isFailure = message?.kind === 'failure';
  return (
    <div
      className='grid min-h-8 grid-cols-1 items-center py-1.5 font-text text-detail text-ink-soft *:col-start-1 *:row-start-1'
      {...data}
    >
      {room.map((content, index) => (
        <div key={index} inert className='invisible'>
          <Words {...content} />
        </div>
      ))}
      <div role='alert'>{isFailure && <Words {...message} />}</div>
      <div role='status'>{message && !isFailure && <Words {...message} />}</div>
    </div>
  );
}
