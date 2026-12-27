import {Landmark} from 'lucide-react';

import {Mark} from '@/components/core/mark';
import {cn} from '@/utils/cn';

import {ACCOUNT_TILE} from './account-tiles';
import {type BankArtwork, BankLogo} from './bank-logo';

export function BankMark({
  name,
  artwork,
  large = false,
  round = false,
}: {
  name: string | null;
  artwork?: BankArtwork;
  large?: boolean;
  round?: boolean;
}) {
  if (round)
    return name?.trim() ? (
      <BankLogo
        bank={{name, ...artwork}}
        className={cn(
          'rounded-full border-0 bg-surface font-text text-ink-soft shadow-none has-[img]:bg-bank-mark-plate',
          large ? 'size-way-mark text-nav-title' : 'size-bank-mark text-bank-mark',
        )}
        imageClassName={large ? 'p-1.75' : 'p-1.25'}
        testId='account-bank-logo'
      />
    ) : (
      <Mark size={large ? 'way' : 'bank'} icon={<Landmark />} />
    );
  if (!name?.trim())
    return (
      <span
        aria-hidden='true'
        className={cn(
          ACCOUNT_TILE,
          'rounded-md',
          large ? '[&_svg]:size-5' : 'size-7 [&_svg]:size-4',
        )}
      >
        <Landmark />
      </span>
    );
  return (
    <BankLogo
      bank={{name, ...artwork}}
      className={cn(
        'rounded-md shadow-none',
        large ? 'size-9 text-body-small' : 'size-7 text-caption',
      )}
      imageClassName={large ? 'p-1' : 'p-0.5'}
      testId='account-bank-logo'
    />
  );
}
