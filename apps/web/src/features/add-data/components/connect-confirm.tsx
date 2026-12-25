import type {BankConnectionAspsp} from '@wisp/contracts';
import {Landmark, ShieldCheck} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine, type FailureInPlace} from '@/components/core/gives-way';
import {BankConnectionLine} from '@/components/shared/bank-connection-line';
import {BankWordmark} from '@/features/banking/components/bank-wordmark';
import {countryName} from '@/utils/countries';

const Point = ({icon, children}: {icon: ReactNode; children: ReactNode}) => (
  <span className='flex gap-3 text-copy text-ink-soft [&_svg]:mt-0.5 [&_svg]:size-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke'>
    {icon}
    <span className='min-w-0 text-pretty wrap-anywhere'>{children}</span>
  </span>
);

export function ConfirmStep({
  bank,
  isStarting,
  startFailure,
  onContinue,
}: {
  bank: BankConnectionAspsp;
  isStarting: boolean;
  startFailure: FailureInPlace;
  onContinue: () => void;
}) {
  return (
    <div className='flex flex-1 flex-col gap-6 pt-4 font-text'>
      <div className='flex flex-1 flex-col items-center justify-center gap-3 text-center'>
        <BankWordmark bank={bank} size='lg' />
        <p className='text-detail text-ink-quiet'>{countryName(bank.country)}</p>
      </div>
      <div className='flex flex-col gap-3'>
        <Point icon={<ShieldCheck aria-hidden />}>
          Wisp can only read your accounts. It can&apos;t move money.
        </Point>
        <FailingLine failure={startFailure}>
          <Point icon={<Landmark aria-hidden />}>
            You approve access at {bank.name}, then come back here.
          </Point>
        </FailingLine>
      </div>
      <div className='flex flex-col gap-3'>
        <Button
          busy={isStarting}
          busyLabel={`Taking you to ${bank.name}…`}
          failed={startFailure.text !== undefined}
          onClick={onContinue}
        >
          Continue to {bank.name}
        </Button>
        <BankConnectionLine className='text-center' />
      </div>
    </div>
  );
}
