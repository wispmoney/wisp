import {CreditCard, Landmark, PiggyBank, Wallet} from 'lucide-react';

import {cn} from '@/utils/cn';

// ISO 20022: cash account type codes, such as SVGS for savings, CARD for a card and CACC for a current account.
export function AccountTypeIcon({type, className}: {type: string | null; className?: string}) {
  const props = {className: cn('size-4', className), strokeWidth: 1.8} as const;
  const normalized = type?.toUpperCase();
  if (normalized === 'SVGS') return <PiggyBank {...props} />;
  if (normalized === 'CARD') return <CreditCard {...props} />;
  if (normalized === 'CACC') return <Wallet {...props} />;
  return <Landmark {...props} />;
}
