import type {ComponentProps, ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

import {MESSAGE_KINDS, type MessageKind} from './message-kinds';

type OpenMessageProps = Omit<ComponentProps<'section'>, 'title'> & {
  kind?: MessageKind;
  icon?: ReactNode;
  title: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  detail?: ReactNode;
  action?: ReactNode;
};

export function OpenMessage({
  kind = 'info',
  icon,
  title,
  titleRef,
  detail,
  action,
  className,
  ...props
}: OpenMessageProps) {
  const {icon: Icon, tone, titleTone} = MESSAGE_KINDS[kind];
  const isTitleBesideButton = Boolean(action) && !detail;
  return (
    <section className={cn('flex items-center gap-x-2.5 py-2 font-text', className)} {...props}>
      <span
        className={cn(
          'mt-2 flex h-lh shrink-0 items-center self-start text-row [&_svg]:size-4.5 [&_svg]:icon-stroke',
          isTitleBesideButton && 'mt-link-line',
          tone,
        )}
      >
        {icon ?? <Icon aria-hidden />}
      </span>
      <div className='flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5'>
        <div
          className={cn(
            'min-w-0 grow-999 basis-3/5 py-2 text-row',
            isTitleBesideButton && 'py-link-line',
          )}
        >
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
        {action && (
          <div className='flex grow flex-wrap items-center justify-between gap-x-2'>{action}</div>
        )}
      </div>
    </section>
  );
}
