import {InlineAnchor} from '@/components/core/button';

const REGISTER_ENTRY =
  'https://euclid.eba.europa.eu/register/pir/view/PSD_AISP/FI_FIN_FSA!29884997';

const REGISTER_LINK = {
  target: '_blank',
  rel: 'noreferrer',
  children: 'Enable Banking Oy',
} as const;

export function BankConnectionLine() {
  return (
    <p className='text-detail text-balance text-ink-quiet'>
      Bank connection by <InlineAnchor href={REGISTER_ENTRY} {...REGISTER_LINK} />, an account
      information service provider registered with the Finnish Financial Supervisory Authority. Wisp
      can only read your accounts. It can&apos;t move money.
    </p>
  );
}
