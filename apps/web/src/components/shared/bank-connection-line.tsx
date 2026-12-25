import type {ReactNode} from 'react';

import {InlineAnchor} from '@/components/core/button';
import {cn} from '@/utils/cn';

const REGISTER_ENTRY =
  'https://euclid.eba.europa.eu/register/pir/view/PSD_AISP/FI_FIN_FSA!29884997';

export function BankConnectionLine({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  return (
    <p className={cn('text-detail text-ink-quiet', className)}>
      Bank connection by{' '}
      <InlineAnchor href={REGISTER_ENTRY} target='_blank' rel='noreferrer'>
        Enable Banking Oy
      </InlineAnchor>
      , an account information service provider registered with the Finnish Financial Supervisory
      Authority. {children}
    </p>
  );
}
