import type {ReactNode} from 'react';

import {GroupHeading} from '@/components/core/group-heading';

export function PaymentGroup({
  title,
  icon,
  tone,
  value,
  action,
  onLight,
  children,
}: {
  title: string;
  icon?: ReactNode;
  tone?: 'attention';
  value?: string | false | null;
  action?: ReactNode;
  onLight?: (isLit: boolean) => void;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      onMouseEnter={() => onLight?.(true)}
      onMouseLeave={() => onLight?.(false)}
    >
      <GroupHeading title={title} icon={icon} tone={tone} value={value} action={action} />
      <ul className='flex flex-col [&_button]:scroll-below-group'>{children}</ul>
    </section>
  );
}
