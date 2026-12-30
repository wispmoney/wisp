import type {ComponentProps, ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

import {MessageFrame} from './message-frame';
import {MESSAGE_KINDS, type MessageKind} from './message-kinds';

type OpenMessageProps = Omit<ComponentProps<'section'>, 'title'> & {
  kind?: MessageKind;
  icon?: ReactNode;
  title: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  titleOpenerName?: string;
  detail?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  onClose?: () => void;
};

export function OpenMessage({
  kind = 'info',
  icon,
  title,
  titleRef,
  titleOpenerName,
  detail,
  children,
  action,
  onClose,
  className,
  ...props
}: OpenMessageProps) {
  const {icon: Icon, tone, titleTone} = MESSAGE_KINDS[kind];
  const isBeside = Boolean(action) && !children;
  const mark = (
    <span
      className={cn('flex h-lh shrink-0 items-center [&_svg]:size-4.5 [&_svg]:icon-stroke', tone)}
    >
      {icon ?? <Icon aria-hidden />}
    </span>
  );
  const words = (
    <div className={cn('min-w-0', isBeside ? 'grow basis-60 wide:basis-auto' : 'flex-1')}>
      <h3
        ref={titleRef}
        tabIndex={titleRef ? -1 : undefined}
        data-report-opener={titleOpenerName}
        className={cn('font-text text-row text-balance wrap-anywhere outline-none', titleTone)}
      >
        {title}
      </h3>
      {detail && (
        <p className='mt-1 text-detail text-pretty wrap-anywhere text-ink-quiet'>{detail}</p>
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
      <div
        className={cn(
          'flex min-w-0 flex-1 gap-x-6 gap-y-2',
          children ? 'flex-col' : 'flex-wrap items-center',
        )}
      >
        {words}
        {children}
        {action && <div className='message-actions'>{action}</div>}
      </div>
    </MessageFrame>
  );
}
