import type {ComponentProps, ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

const TONES = {
  info: {icon: 'text-ink-quiet', title: 'text-ink'},
  failure: {icon: 'text-negative', title: 'text-negative'},
} as const;

type PageMessageProps = Omit<ComponentProps<'section'>, 'title'> & {
  kind?: keyof typeof TONES;
  icon: ReactNode;
  title: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  detail?: ReactNode;
  action?: ReactNode;
};

export function PageMessage({
  kind = 'info',
  icon,
  title,
  titleRef,
  detail,
  action,
  className,
  ...props
}: PageMessageProps) {
  const tone = TONES[kind];
  return (
    <section
      className={cn('flex items-center justify-between gap-x-2.5 py-2 font-text', className)}
      {...props}
    >
      <span
        className={cn(
          'flex h-lh shrink-0 items-center self-start pt-2 text-row [&_svg]:size-4.5 [&_svg]:icon-stroke',
          tone.icon,
        )}
      >
        {icon}
      </span>
      <div className='min-w-0 flex-1 py-2'>
        <h3
          ref={titleRef}
          tabIndex={titleRef ? -1 : undefined}
          className={cn('font-text text-row text-balance wrap-anywhere outline-none', tone.title)}
        >
          {title}
        </h3>
        {detail && (
          <p className='mt-1 text-detail text-balance wrap-anywhere text-ink-quiet'>{detail}</p>
        )}
      </div>
      {action}
    </section>
  );
}
