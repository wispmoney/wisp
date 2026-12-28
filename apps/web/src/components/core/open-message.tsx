import type {ComponentProps, ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

import {MessageFrame} from './message-frame';
import {MESSAGE_KINDS, type MessageKind} from './message-kinds';

type OpenMessageProps = Omit<ComponentProps<'section'>, 'title'> & {
  kind?: MessageKind;
  icon?: ReactNode;
  title: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  detail?: ReactNode;
  action?: ReactNode;
  onClose?: () => void;
};

export function OpenMessage({
  kind = 'info',
  icon,
  title,
  titleRef,
  detail,
  action,
  onClose,
  className,
  ...props
}: OpenMessageProps) {
  const {icon: Icon, tone, titleTone} = MESSAGE_KINDS[kind];
  const mark = (
    <span
      className={cn('flex h-lh shrink-0 items-center [&_svg]:size-4.5 [&_svg]:icon-stroke', tone)}
    >
      {icon ?? <Icon aria-hidden />}
    </span>
  );
  const words = (
    <div className={cn('min-w-0', action ? 'grow basis-3/5 wide:basis-auto' : 'flex-1')}>
      <h3
        ref={titleRef}
        tabIndex={titleRef ? -1 : undefined}
        className={cn('font-text text-row text-balance wrap-anywhere outline-none', titleTone)}
      >
        {title}
      </h3>
      {detail && (
        <p className='mt-1 text-detail text-balance wrap-anywhere text-ink-quiet'>{detail}</p>
      )}
    </div>
  );
  if (!action && !onClose)
    return (
      <section className={cn('flex gap-x-2.5 py-4 font-text text-row', className)} {...props}>
        {mark}
        {words}
      </section>
    );
  return (
    <MessageFrame kind={kind} onClose={onClose} className={className} {...props}>
      {mark}
      <div className='flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-2'>
        {words}
        {action && <div className='message-actions'>{action}</div>}
      </div>
    </MessageFrame>
  );
}
