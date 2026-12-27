import {type ReactNode, useId} from 'react';

import {GroupHeading} from '@/components/shared/property-list';

export function StickyHeading({children}: {children: ReactNode}) {
  return (
    <div className='pinned-paper top-(--group-top,0px) z-10 -mt-1 pt-1 short:top-auto'>
      {children}
    </div>
  );
}

export function ScrollingGroup({
  title,
  description,
  action,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className='mt-8 min-w-0 first:mt-0'>
      <StickyHeading>
        <GroupHeading id={headingId} title={title} description={description} action={action} />
      </StickyHeading>
      {children}
    </section>
  );
}
