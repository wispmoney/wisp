import type {BankConnectionAspsp} from '@wisp/contracts';

import {cn} from '@/utils/cn';

import {BankLogo} from './bank-logo';

export function BankWordmark({
  bank,
  size = 'md',
  className,
}: {
  bank: Pick<BankConnectionAspsp, 'name' | 'logoUrl' | 'logo'>;
  size?: 'md' | 'lg';
  className?: string;
}) {
  return (
    <BankLogo
      bank={bank}
      testId='bank-wordmark'
      className={cn(
        'font-text',
        size === 'lg'
          ? 'h-bank-plate-large-height w-bank-plate-large text-subheading'
          : 'h-bank-plate-height w-bank-plate text-detail',
        className,
      )}
      imageClassName={cn(
        'w-auto max-w-full object-center',
        size === 'lg' ? 'px-3 py-2.5' : 'px-2 py-1.5',
      )}
    />
  );
}
