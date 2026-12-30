import type {BankTransactionCategory} from '@wisp/contracts';
import {ArrowRight} from 'lucide-react';

import {Button} from '@/components/core/button';
import {HoldRoom} from '@/components/core/hold-room';
import {LineBone} from '@/components/core/line-bone';
import {categoryMark} from '@/features/banking/utils/bank-transaction-category-meta';
import {formatBankTransactionCategory} from '@/features/banking/utils/formatters';
import {useIsOnline} from '@/hooks/use-connection';
import {cn} from '@/utils/cn';
import {formatCount} from '@/utils/count';
import {DOT} from '@/utils/dotted';
import {formatCurrency} from '@/utils/format-currency';

import {CategoryChoiceMark} from './category-step';
import {type CategoryEffect, type EffectLine, UNCATEGORIZED} from './use-category-effect';

const Words = ({text, asRoom}: {text: string; asRoom: boolean}) =>
  asRoom ? <span data-words={text} className='after:content-[attr(data-words)]' /> : text;

function Pair({
  was,
  will,
  inPeriod,
  asRoom = false,
}: {
  was: string;
  will: string;
  inPeriod?: string;
  asRoom?: boolean;
}) {
  return (
    <span
      aria-hidden={asRoom || undefined}
      className={cn(
        'flex flex-wrap content-start items-center gap-x-1.5 group-data-[side=end]/amounts:justify-end',
        asRoom && 'invisible',
      )}
    >
      <span className='flex items-center gap-1.5'>
        <span className='text-effect-before text-ink-quiet'>
          <Words text={was} asRoom={asRoom} />
        </span>
        <ArrowRight aria-hidden className='size-3.5 icon-stroke text-ink-quiet' />
        {!asRoom && <span className='sr-only'> becomes </span>}
      </span>
      <span className='text-effect-after text-ink'>
        <Words text={will} asRoom={asRoom} />
        {inPeriod && <span className='sr-only'>{inPeriod}</span>}
      </span>
    </span>
  );
}

function Amounts({
  line: {was, will, moves, room},
  currency,
  side,
  inPeriod,
}: {
  line: EffectLine;
  currency: string;
  side: 'start' | 'end';
  inPeriod?: string;
}) {
  const money = (amount: number) => formatCurrency(amount, currency);
  return (
    <span
      data-side={side}
      className='group/amounts grid max-w-full min-w-0 whitespace-nowrap tabular-nums *:col-start-1 *:row-start-1'
    >
      {moves && <Pair was={money(was)} will={money(will)} inPeriod={inPeriod} />}
      {(!moves || inPeriod) && (
        <span
          aria-hidden={moves || undefined}
          className={cn(
            'text-effect-before whitespace-normal text-ink-quiet group-data-[side=end]/amounts:text-right',
            moves && 'invisible',
          )}
        >
          <Words text={money(was) + (inPeriod ?? '')} asRoom={moves} />
        </span>
      )}
      {room.map((most, index) => (
        <Pair key={index} asRoom was={money(was)} will={money(most)} />
      ))}
    </span>
  );
}

export function EffectUnderTick({
  effect: {currency, inPeriod, underTick},
  category,
}: {
  effect: CategoryEffect;
  category: string;
}) {
  const line = underTick(category);
  if (!line) return null;
  return (
    <span className='mt-0.5 block min-h-lh text-effect-before'>
      {currency && <Amounts line={line} currency={currency} side='start' inPeriod={inPeriod} />}
    </span>
  );
}

const elsewhereLine = (count: number) =>
  count === 1
    ? "1 of these is in another month, so it doesn't count here."
    : `${formatCount(count)} of these are in other months, so they don't count here.`;

export function EffectPreview({
  effect: {name, failed, refetch, currency, above, elsewhere, hasEffect},
}: {
  effect: CategoryEffect;
}) {
  const online = useIsOnline();
  if (above.length === 0 && !(failed && hasEffect)) return null;
  const largest = Math.max(...above.flatMap(({was, room}) => [was, ...room]));
  return (
    <div className='grid grid-cols-[minmax(0,1fr)] border-t border-rule pt-4'>
      {above.length > 0 && (
        <section
          aria-labelledby='effect-heading'
          aria-hidden={!currency || undefined}
          className={cn('col-start-1 row-start-1 flex flex-col gap-2.5', failed && 'invisible')}
        >
          <h3 id='effect-heading' className='font-text text-effect-heading text-ink-quiet'>
            {name}
            {DOT}All accounts
          </h3>
          {above.map((line) => {
            const {key, will} = line;
            const shown = key === UNCATEGORIZED ? 'NEEDS_REVIEW' : (key as BankTransactionCategory);
            const {tone} = categoryMark(shown);
            return (
              <div key={key} data-testid={`effect-${key}`} className='flex items-center gap-3'>
                <CategoryChoiceMark category={shown} size='effect' />
                <span className='flex min-w-0 flex-1 flex-col gap-1.5'>
                  <span className='flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5'>
                    <span className='text-effect-name wrap-anywhere'>
                      {formatBankTransactionCategory(shown)}
                    </span>
                    <span className='ml-auto max-w-full min-w-0'>
                      {currency ? (
                        <Amounts line={line} currency={currency} side='end' />
                      ) : (
                        <LineBone className='h-3 w-28' />
                      )}
                    </span>
                  </span>
                  <span
                    aria-hidden
                    className='h-impact-track overflow-hidden rounded-full bg-surface'
                  >
                    <span
                      className='block h-full rounded-full'
                      style={{
                        width: `${currency && largest > 0 ? (Math.max(0, will) / largest) * 100 : 0}%`,
                        backgroundColor: tone ?? 'var(--color-ink-quiet)',
                      }}
                    />
                  </span>
                </span>
              </div>
            );
          })}
          {elsewhere.most > 0 && (
            <p role='status' className='text-detail text-pretty text-ink-quiet'>
              <HoldRoom as='text' room={[elsewhereLine(1), elsewhereLine(elsewhere.most)]}>
                {currency && elsewhere.ticked > 0 && elsewhereLine(elsewhere.ticked)}
              </HoldRoom>
            </p>
          )}
        </section>
      )}
      {failed && (
        <p className='col-start-1 row-start-1 flex flex-wrap content-start items-center gap-x-3 text-detail text-ink-quiet'>
          {online ? (
            <>
              {"Couldn't load this month's spending, so its effect isn't shown."}
              <Button variant='text' onClick={() => void refetch()}>
                Try again
              </Button>
            </>
          ) : (
            "You're offline, so the effect on this month's spending isn't shown."
          )}
        </p>
      )}
    </div>
  );
}
