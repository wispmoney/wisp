import {type FigureText, smallCents} from '@/utils/figure-text';
import {amountParts} from '@/utils/format-currency';

import {Figure} from './figure';
import {WordBone} from './line-bone';

type TotalProps = {
  amount: number | null;
  currency: string;
  longest?: FigureText;
};

const LOOK = 'inline-block pt-display-top text-ink';

export function SmallCents({amount, currency}: {amount: number; currency: string}) {
  const {whole, cents, after} = amountParts(amount, currency);
  if (!cents) return whole;
  return (
    <>
      {whole}
      <span className='text-cents'>{cents}</span>
      {after}
    </>
  );
}

export function Total({amount, currency, longest}: TotalProps) {
  return (
    <Figure size='total' longest={longest ?? smallCents(amount ?? 0, currency)} className={LOOK}>
      {amount === null ? (
        <span aria-hidden className='invisible'>
          0
        </span>
      ) : (
        <SmallCents amount={amount} currency={currency} />
      )}
    </Figure>
  );
}

export function TotalBone() {
  return (
    <Figure size='total' longest={{text: '0'}} className={LOOK}>
      <WordBone className='w-[3.5em]' />
    </Figure>
  );
}
