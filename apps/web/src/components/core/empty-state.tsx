import type {ReactNode} from 'react';

type EmptyStateProps = {
  icon: ReactNode;
  title: string;
  /** The cause and the next step. */
  detail?: string;
  action?: ReactNode;
};

export function EmptyState({icon, title, detail, action}: EmptyStateProps) {
  return (
    <div className='flex flex-col items-center px-2.5 pt-14 pb-6 text-center font-text text-copy text-ink'>
      <span aria-hidden className='mb-3.75 text-action [&_svg]:size-6 [&_svg]:icon-stroke'>
        {icon}
      </span>
      <h2 className='pt-display-top font-display text-subheading [overflow-wrap:anywhere]'>
        {title}
      </h2>
      {detail && <p className='my-2.5 [overflow-wrap:anywhere] text-ink-quiet'>{detail}</p>}
      {action}
    </div>
  );
}
