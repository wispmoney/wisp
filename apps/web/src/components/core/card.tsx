import type {ComponentProps, ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

type CardProps = Omit<ComponentProps<'section'>, 'title'> & {
  icon?: ReactNode;
  title: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  detail?: ReactNode;
  action?: ReactNode;
};

export function Card({icon, title, titleRef, detail, action, className, ...props}: CardProps) {
  return (
    <section
      className={cn(
        'flex items-center justify-between rounded-input bg-surface py-2 pr-4 pl-4 font-text',
        icon ? 'gap-x-3' : 'flex-wrap gap-x-4',
        className,
      )}
      {...props}
    >
      {icon && (
        <span className='flex h-lh shrink-0 items-center self-start pt-2 text-row text-ink-quiet [&_svg]:size-4.5 [&_svg]:icon-stroke'>
          {icon}
        </span>
      )}
      <div className='min-w-0 flex-1 py-2'>
        <h3
          ref={titleRef}
          tabIndex={titleRef ? -1 : undefined}
          className='font-text text-row text-balance wrap-anywhere text-ink outline-none'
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
