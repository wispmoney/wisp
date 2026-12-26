import type {BankConnectionAspsp} from '@wisp/contracts';

import {BankLogo} from './bank-logo';

export function BankWordmark({
  bank,
}: {
  bank: Pick<BankConnectionAspsp, 'name' | 'logoUrl' | 'logo'>;
}) {
  return (
    <BankLogo
      bank={bank}
      testId='bank-wordmark'
      className='h-9 w-[min(--spacing(28),28vw)] text-body-small'
      imageClassName='w-auto max-w-full object-center px-2 py-1.5'
    />
  );
}
