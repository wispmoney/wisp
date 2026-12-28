import {Landmark} from 'lucide-react';

import {Mark} from '@/components/core/mark';
import {cn} from '@/utils/cn';

import {type BankArtwork, BankLogo} from './bank-logo';

const SIZES = {
  bank: {mark: 'size-bank-mark text-bank-mark', image: 'p-1.25'},
  way: {mark: 'size-way-mark text-nav-title', image: 'p-1.75'},
  identity: {
    mark: 'size-identity-mark text-nav-title wide:size-identity-mark-wide',
    image: 'p-2',
  },
} as const;

export function BankMark({
  name,
  artwork,
  large = false,
  size = large ? 'way' : 'bank',
}: {
  name: string | null;
  artwork?: BankArtwork;
  large?: boolean;
  size?: keyof typeof SIZES;
}) {
  if (!name?.trim()) return <Mark size={size} icon={<Landmark />} />;
  return (
    <BankLogo
      bank={{name, ...artwork}}
      className={cn(
        'rounded-full border-0 bg-surface font-text text-ink-soft shadow-none has-[img]:bg-bank-mark-plate',
        SIZES[size].mark,
      )}
      imageClassName={SIZES[size].image}
      testId='account-bank-logo'
    />
  );
}
