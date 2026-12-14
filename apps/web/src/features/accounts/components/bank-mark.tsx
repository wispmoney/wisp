import {Landmark} from 'lucide-react';

import {ACCOUNT_TILE} from '@/features/banking/components/account-tiles';
import {type BankArtwork, BankLogo} from '@/features/banking/components/bank-logo';
import {cn} from '@/utils/cn';

/** A bank's small logo before its name or its account's; a bank icon where the statements named no bank. */
export function BankMark({
  name,
  artwork,
  large = false,
}: {
  name: string | null;
  artwork?: BankArtwork;
  /** For a row of two lines. */
  large?: boolean;
}) {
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
