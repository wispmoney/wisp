import type {ReactNode} from 'react';

type GroupHeadingProps = {
  title: ReactNode;
  value?: ReactNode;
};

export function GroupHeading({title, value}: GroupHeadingProps) {
  return (
    <header
      data-group-heading
      className='pinned-paper top-(--group-top,0) z-10 flex min-h-group-head flex-wrap content-center items-center justify-between gap-x-3 border-t border-rule font-text [--pinned-rise:calc(var(--spacing-hairline)*-1)] short:top-auto'
    >
      <h2 className='min-w-0 pt-display-top font-display text-group-title text-[length:var(--text-group-title-fit)] wrap-anywhere text-ink'>
        {title}
      </h2>
      {value && (
        <span className='text-group-value whitespace-nowrap text-ink-quiet tabular-nums'>
          {value}
        </span>
      )}
    </header>
  );
}
