import type {ReactNode} from 'react';

import {GroupHeading} from '@/components/core/group-heading';

export function PaymentGroup({
  title,
  heading = title,
  value,
  id,
  onLight,
  children,
}: {
  title: string;
  heading?: ReactNode;
  value?: string | false | null;
  id?: string;
  onLight?: (isLit: boolean) => void;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      aria-label={title}
      className='scroll-mt-focus-room outline-none'
      onMouseEnter={() => onLight?.(true)}
      onMouseLeave={() => onLight?.(false)}
    >
      <GroupHeading title={heading} value={value} />
      <ul className='flex flex-col [&_button]:scroll-below-group'>{children}</ul>
    </section>
  );
}
