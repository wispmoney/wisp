import type {ReactNode} from 'react';

type SectionHeadingProps = {
  title: ReactNode;
  action?: ReactNode;
  id?: string;
};

export function SectionHeading({title, action, id}: SectionHeadingProps) {
  return (
    <div className='flex min-h-11.5 items-center justify-between gap-2.5 font-text'>
      <h2
        id={id}
        className='my-1.5 min-w-0 pt-heading-top font-display text-heading text-balance wrap-anywhere text-ink'
      >
        {title}
      </h2>
      {action && <span className='-mr-0.75 shrink-0'>{action}</span>}
    </div>
  );
}
