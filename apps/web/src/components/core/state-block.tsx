import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export type StateBlockProps = {
  icon: ReactNode;
  title: string;
  detail?: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
  size?: 'page' | 'section';
  titleAs?: 'h1' | 'h2' | 'h3';
  announced?: boolean;
};

export function StateBlock({
  icon,
  title,
  detail,
  note,
  action,
  size = 'page',
  titleAs,
  announced = false,
}: StateBlockProps) {
  const isPage = size === 'page';
  const Title = titleAs ?? (isPage ? 'h2' : 'h3');
  return (
    <div
      className={cn(
        'flex flex-col items-center px-2.5 text-center font-text text-copy text-ink',
        isPage ? 'pt-14 pb-6' : 'pt-6 pb-4',
      )}
    >
      <div role={announced ? 'alert' : undefined} className='flex max-w-full flex-col items-center'>
        <span
          aria-hidden
          className={cn(
            'text-action [&_svg]:icon-stroke',
            isPage ? 'mb-3.75 [&_svg]:size-6' : 'mb-2 [&_svg]:size-5',
          )}
        >
          {icon}
        </span>
        <Title
          className={cn(
            'max-w-full text-balance wrap-anywhere',
            isPage ? 'pt-display-top font-display text-subheading' : 'font-text text-row',
          )}
        >
          {title}
        </Title>
        {detail && (
          <p
            className={cn(
              'max-w-full text-pretty wrap-anywhere text-ink-quiet',
              isPage ? 'my-2.5' : 'mt-1 mb-1.5 text-detail',
            )}
          >
            {detail}
          </p>
        )}
      </div>
      {note && (
        <p
          className={cn(
            'max-w-full text-detail wrap-anywhere text-ink-quiet tabular-nums',
            isPage ? 'mb-2.5' : 'mb-1.5',
          )}
        >
          {note}
        </p>
      )}
      {action && (
        <div className='flex max-w-full flex-wrap items-center justify-center gap-x-6 gap-y-1.5 has-data-[variant=primary]:mt-1.5 *:data-[variant=primary]:w-auto *:data-[variant=primary]:px-6'>
          {action}
        </div>
      )}
    </div>
  );
}
