import type {ReactNode} from 'react';

type SectionHeadingProps = {
  title: ReactNode;
  /** A text `Button` on the heading's line. */
  action?: ReactNode;
  id?: string;
};

export function SectionHeading({title, action, id}: SectionHeadingProps) {
  return (
    <div className='flex min-h-11.5 items-center justify-between gap-2.5 font-text'>
      <h2 id={id} className='pt-heading-top font-display text-heading text-ink'>
        {title}
      </h2>
      {action}
    </div>
  );
}
