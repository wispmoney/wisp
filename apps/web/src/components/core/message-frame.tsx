import {X} from 'lucide-react';
import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

import {IconButton} from './icon-button';
import type {MessageKind} from './message-kinds';

const GROUND: Record<MessageKind, string | undefined> = {
  failure: 'bg-negative-ground',
  warning: 'bg-attention-ground',
  info: undefined,
};

const LOOK = {
  row: 'flex gap-x-2.5 text-row',
  line: 'text-control text-ink-quiet',
} as const;

type MessageFrameProps = ComponentProps<'section'> & {
  kind?: MessageKind;
  look?: keyof typeof LOOK;
  onClose?: () => void;
};

export function MessageFrame({
  kind = 'info',
  look = 'row',
  onClose,
  className,
  children,
  ...props
}: MessageFrameProps) {
  return (
    <section
      className={cn(
        'message-frame font-text',
        LOOK[look],
        onClose && 'message-closable',
        GROUND[kind],
        className,
      )}
      {...props}
    >
      {children}
      {onClose && (
        <div className='message-close'>
          <IconButton label='Close' icon={<X />} onClick={onClose} />
        </div>
      )}
    </section>
  );
}
