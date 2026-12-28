import {Landmark} from 'lucide-react';

import {Mark} from '@/components/core/mark';
import {cn} from '@/utils/cn';

import {type BankArtwork, BankLogo} from './bank-logo';

export function BankMark({
  name,
  artwork,
  large = false,
}: {
  name: string | null;
  artwork?: BankArtwork;
  large?: boolean;
}) {
  if (!name?.trim()) return <Mark size={large ? 'way' : 'bank'} icon={<Landmark />} />;
  return (
    <BankLogo
      bank={{name, ...artwork}}
      className={cn(
        'rounded-full border-0 bg-surface font-text text-ink-soft shadow-none has-[img]:bg-bank-mark-plate',
        large ? 'size-way-mark text-nav-title' : 'size-bank-mark text-bank-mark',
      )}
      imageClassName={large ? 'p-1.75' : 'p-1.25'}
      testId='account-bank-logo'
    />
  );
}
