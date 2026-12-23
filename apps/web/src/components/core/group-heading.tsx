import type {ReactNode} from 'react';

type GroupHeadingProps = {
  title: ReactNode;
  value?: ReactNode;
};

export function GroupHeading({title, value}: GroupHeadingProps) {
  return (
    <header
      data-group-heading
      className='sticky top-(--group-top,0) z-10 flex h-group-head items-center justify-between gap-3 border-t border-rule bg-paper font-text'
    >
      <h2 className='min-w-0 truncate pt-display-top font-display text-group-title text-[length:var(--text-group-title-fit)] text-ink'>
        {title}
      </h2>
      {value && (
        <span className='shrink-0 text-group-value text-ink-quiet tabular-nums'>{value}</span>
      )}
    </header>
  );
}
