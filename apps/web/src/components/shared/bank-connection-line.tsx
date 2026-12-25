import {InlineAnchor} from '@/components/core/button';
import {cn} from '@/utils/cn';

import {TEXT_LINK} from './text-link';

const REGISTER_ENTRY =
  'https://euclid.eba.europa.eu/register/pir/view/PSD_AISP/FI_FIN_FSA!29884997';

const REGISTER_LINK = {
  target: '_blank',
  rel: 'noreferrer',
  children: 'Enable Banking Oy',
} as const;

export function BankConnectionLine({
  look = 'old',
  className,
}: {
  look?: 'old' | 'new';
  className?: string;
}) {
  const isNew = look === 'new';
  return (
    <p
      className={cn(
        isNew ? 'text-detail text-ink-quiet' : 'text-body-small text-muted-foreground',
        className,
      )}
    >
      Bank connection by{' '}
      {isNew ? (
        <InlineAnchor href={REGISTER_ENTRY} {...REGISTER_LINK} />
      ) : (
        <a href={REGISTER_ENTRY} className={TEXT_LINK} {...REGISTER_LINK} />
      )}
      , an account information service provider registered with the Finnish Financial Supervisory
      Authority. Wisp can only read your accounts. It can&apos;t move money.
    </p>
  );
}
