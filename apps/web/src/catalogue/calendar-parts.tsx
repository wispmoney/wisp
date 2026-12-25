import {Dumbbell, House, ShoppingBasket, Tv, Zap} from 'lucide-react';
import {useState} from 'react';

import type {FittingTexts} from '@/components/core/fitting-text';
import {Mark} from '@/components/core/mark';
import {PaymentCalendar, type PaymentDay} from '@/components/core/payment-calendar';

import {Chapter, ForcedWithin, Specimen} from './parts';

const ICONS = [Zap, House, Tv, Dumbbell, ShoppingBasket];
const FROM = '2026-06-15';
const TODAY = '2026-06-18';
const TO = '2026-07-17';

function due(count: number, amount: FittingTexts, isLate = false): PaymentDay {
  return {
    marks: Array.from({length: count}, (_, index) => {
      const Icon = ICONS[index % ICONS.length];
      return <Mark key={index} size='cell' icon={<Icon />} />;
    }),
    amount,
    isLate,
    spoken: `${count} ${count === 1 ? 'payment' : 'payments'}, ${amount[0].text}${isLate ? ', late' : ''}`,
  };
}

const PAYMENTS = new Map([
  ['2026-06-15', due(1, [{text: '€77.00'}], true)],
  ['2026-06-18', due(1, [{text: '€9.99'}])],
  ['2026-06-22', due(2, [{text: '€55.11'}])],
  ['2026-06-25', due(3, [{text: '€1,240.00'}, {text: '€1,240'}])],
  [
    '2026-07-01',
    due(12, [{text: '€123,456.78'}, {text: '€123,457'}, {text: '€123.5k'}, {text: '123.5k'}]),
  ],
  ['2026-07-17', due(1, [{text: '€30.00'}])],
]);

const RANGE = {label: 'Payment days', from: FROM, to: TO, today: TODAY};
const TWO_WEEKS = {...RANGE, to: '2026-06-28'};

function Demo({sample, starts}: {sample: string; starts?: string}) {
  const [chosen, setChosen] = useState(starts);
  return (
    <div data-sample={sample}>
      <PaymentCalendar {...RANGE} payments={PAYMENTS} chosen={chosen} onChoose={setChosen} />
    </div>
  );
}

const NO_PAYMENTS = new Map<string, PaymentDay>();
const nothing = () => undefined;

export function CalendarParts() {
  return (
    <Chapter id='payment-calendar' title='Payment calendar'>
      <div className='flex max-w-184 flex-col gap-8'>
        <Specimen state='A late day, today, one payment, several and many'>
          <Demo sample='payment-calendar' />
        </Specimen>
        <Specimen state='A chosen day'>
          <Demo sample='payment-calendar-chosen' starts='2026-06-22' />
        </Specimen>
        {(['hover', 'focus'] as const).map((force) => (
          <Specimen key={force} state={force === 'hover' ? 'Hover' : 'Focus'}>
            <ForcedWithin
              data-sample={`payment-calendar-${force}`}
              parts='[data-day="2026-06-22"]'
              force={force}
            >
              <PaymentCalendar {...TWO_WEEKS} payments={PAYMENTS} onChoose={nothing} />
            </ForcedWithin>
          </Specimen>
        ))}
        <Specimen state='Focus on a chosen day'>
          <ForcedWithin
            data-sample='payment-calendar-chosen-focus'
            parts='[data-day="2026-06-22"]'
            force='focus'
          >
            <PaymentCalendar
              {...TWO_WEEKS}
              payments={PAYMENTS}
              chosen='2026-06-22'
              onChoose={nothing}
            />
          </ForcedWithin>
        </Specimen>
        <Specimen state='A day marked from its payment in the list'>
          <div data-sample='payment-calendar-lit'>
            <PaymentCalendar
              {...TWO_WEEKS}
              payments={PAYMENTS}
              onChoose={nothing}
              lit='2026-06-22'
            />
          </div>
        </Specimen>
        <Specimen state='Before the payments are known: the first day known, then not'>
          <div className='flex flex-col gap-8'>
            {(['past-days', 'every-day'] as const).map((waits) => (
              <div key={waits} data-sample={`payment-calendar-waits-${waits}`}>
                <PaymentCalendar
                  {...TWO_WEEKS}
                  payments={NO_PAYMENTS}
                  onChoose={nothing}
                  waits={waits}
                />
              </div>
            ))}
          </div>
        </Specimen>
      </div>
    </Chapter>
  );
}
