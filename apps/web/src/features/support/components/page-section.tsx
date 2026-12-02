import {Link} from '@tanstack/react-router';

import {cn} from '@/utils/cn';

import {TEXT_LINK} from '../constants';

/** One titled part of Help, the privacy notice or Terms. */
export function PageSection({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('space-y-2', className)}>
      <h2 className='text-section-title text-pretty'>{title}</h2>
      <div className='space-y-2 text-body [&_li]:ml-4 [&_ul]:list-disc [&_ul]:space-y-1'>
        {children}
      </div>
    </section>
  );
}

/** The links every support page ends with, leaving out the page itself. */
export function SupportPageLinks({current}: {current: '/help' | '/privacy' | '/terms'}) {
  const links = (
    [
      {to: '/help', label: 'Help'},
      {to: '/privacy', label: 'Privacy notice'},
      {to: '/terms', label: 'Terms'},
      {to: '/official', label: 'Official addresses'},
    ] as const
  ).filter(({to}) => to !== current);
  return (
    <nav aria-label='More about Wisp' className='flex flex-wrap gap-x-4 border-t pt-2'>
      {links.map(({to, label}) => (
        <Link
          key={to}
          to={to}
          className={cn(
            TEXT_LINK,
            'inline-flex min-h-11 items-center text-body-small text-muted-foreground hover:text-foreground',
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
