import {Dumbbell, House, ShoppingBasket, Tv, Zap} from 'lucide-react';
import {useState} from 'react';

import {DayGrid} from '@/components/core/day-grid';
import type {FittingTexts} from '@/components/core/fitting-text';
import {LogoMark, Mark} from '@/components/core/mark';
import {PaymentCalendar, type PaymentDay} from '@/components/core/payment-calendar';

import {Chapter, ForcedWithin, Specimen} from './parts';
import {type SampleLogo, sampleLogoUrl} from './sample-logos';

const ICONS = [Zap, House, Tv, Dumbbell, ShoppingBasket];
const LOGOS: SampleLogo[] = ['stripes', 'diamond', 'steps', 'moons', 'corner'];
const FROM = '2026-06-16';
const TODAY = '2026-06-18';
const TO = '2026-07-17';

function due(count: number, amount: FittingTexts, isLate = false): PaymentDay {
  return {
    marks: Array.from({length: count}, (_, index) => {
      const Icon = ICONS[index % ICONS.length];
      return <Mark key={index} solid size='cell' icon={<Icon />} />;
    }),
    amount,
    isLate,
    spoken: `${count} ${count === 1 ? 'payment' : 'payments'}, ${amount[0].text}${isLate ? ', late' : ''}`,
  };
}

const PAYMENTS = new Map([
  ['2026-06-16', due(1, [{text: '€77.00'}], true)],
  ['2026-06-18', due(1, [{text: '€9.99'}])],
  ['2026-06-22', due(2, [{text: '€55.11'}])],
  ['2026-06-25', due(3, [{text: '€1,240.00'}, {text: '€1,240'}])],
  [
    '2026-07-01',
    due(12, [{text: '€123,456.78'}, {text: '€123,457'}, {text: '€123.5k'}, {text: '123.5k'}]),
  ],
  ['2026-07-17', due(1, [{text: '€30.00'}])],
]);

const logoMarks = (logos: SampleLogo[]) =>
  logos.map((logo, index) => <LogoMark key={index} src={sampleLogoUrl(logo)} size='cell' />);

function withLogos(count: number, amount: FittingTexts, isLate = false): PaymentDay {
  const logos = Array.from({length: count}, (_, index) => LOGOS[index % LOGOS.length]);
  return {...due(count, amount, isLate), marks: logoMarks(logos)};
}

const WITH_LOGOS = new Map([
  ['2026-06-16', withLogos(1, [{text: '€77.00'}], true)],
  ['2026-06-18', withLogos(1, [{text: '€9.99'}])],
  ['2026-06-19', withLogos(2, [{text: '€55.11'}])],
  ['2026-06-22', withLogos(3, [{text: '€1,240.00'}, {text: '€1,240'}])],
  ['2026-06-24', due(1, [{text: '€18.50'}])],
  ['2026-06-26', withLogos(5, [{text: '€980.40'}])],
  ['2026-06-30', {...due(2, [{text: '€20.00'}]), marks: logoMarks(['wide', 'transparent'])}],
  ['2026-07-03', {...due(2, [{text: '€24.00'}]), marks: logoMarks(['white', 'small'])}],
  ['2026-07-01', withLogos(12, [{text: '€12,345.67'}, {text: '€12,346'}, {text: '€12.3k'}])],
]);

const RANGE = {
  label: 'Payment days',
  from: FROM,
  to: TO,
  today: TODAY,
  outside: 'not in the next 30 days',
};
const TWO_WEEKS = {...RANGE, to: '2026-06-28'};

function Demo({
  sample,
  starts,
  payments = PAYMENTS,
}: {
  sample: string;
  starts?: string;
  payments?: ReadonlyMap<string, PaymentDay>;
}) {
  const [chosen, setChosen] = useState(starts);
  return (
    <div data-sample={sample}>
      <PaymentCalendar {...RANGE} payments={payments} chosen={chosen} onChoose={setChosen} />
    </div>
  );
}

const NO_PAYMENTS = new Map<string, PaymentDay>();
const TODAY_DUE = new Map([[TODAY, due(1, [{text: '€9.99'}])]]);
const nothing = () => undefined;

function DaysDemo({chosen}: {chosen: number | null}) {
  const [day, setDay] = useState(chosen);
  return <DayGrid label='Day of the month' last={31} value={day} onValueChange={setDay} />;
}

function ArrowsOnlyMoveDemo() {
  const [day, setDay] = useState(12);
  return (
    <div data-sample='day-grid-arrows'>
      <DayGrid
        arrowsOnlyMove
        label='Day of the month'
        last={28}
        value={day}
        onValueChange={setDay}
      />
    </div>
  );
}

export function DayGrids() {
  return (
    <Chapter id='day-grids' title='Day grid'>
      <div className='flex max-w-96 flex-col gap-8'>
        <Specimen state='A chosen day'>
          <div data-sample='day-grid'>
            <DaysDemo chosen={25} />
          </div>
        </Specimen>
        <Specimen state='No day chosen, up to the 28th'>
          <div data-sample='day-grid-none'>
            <DayGrid label='Day of the month' last={28} value={null} onValueChange={nothing} />
          </div>
        </Specimen>
        {(['hover', 'focus', 'press'] as const).map((force) => (
          <Specimen key={force} state={{hover: 'Hover', focus: 'Focus', press: 'Press'}[force]}>
            <ForcedWithin data-sample={`day-grid-${force}`} parts='[data-day="9"]' force={force}>
              <DayGrid label='Day of the month' last={14} value={null} onValueChange={nothing} />
            </ForcedWithin>
          </Specimen>
        ))}
        <Specimen state='Focus on the chosen day'>
          <ForcedWithin data-sample='day-grid-chosen-focus' parts='[data-day="9"]' force='focus'>
            <DayGrid label='Day of the month' last={14} value={9} onValueChange={nothing} />
          </ForcedWithin>
        </Specimen>
        <Specimen state='Arrows only move, a press chooses'>
          <ArrowsOnlyMoveDemo />
        </Specimen>
        <Specimen state='While saving'>
          <div data-sample='day-grid-busy'>
            <DayGrid busy label='Day of the month' last={31} value={9} onValueChange={nothing} />
          </div>
        </Specimen>
      </div>
    </Chapter>
  );
}

export function CalendarParts() {
  return (
    <Chapter id='payment-calendar' title='Payment calendar'>
      <div className='flex max-w-184 flex-col gap-8'>
        <Specimen state='A late day, today, one payment, several and many'>
          <Demo sample='payment-calendar' />
        </Specimen>
        <Specimen state='With logos: one, two, three, more, a day without one, and wide, transparent, white and small ones'>
          <Demo sample='payment-calendar-logos' payments={WITH_LOGOS} starts='2026-06-26' />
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
        {(
          [
            ['plain', NO_PAYMENTS, undefined],
            ['due', TODAY_DUE, undefined],
            ['chosen', TODAY_DUE, TODAY],
          ] as const
        ).map(([name, payments, chosen]) => (
          <Specimen key={name} state={`Today on a phone without room for its word, ${name}`}>
            <div data-sample={`payment-calendar-today-${name}`} className='max-wide:max-w-72'>
              <PaymentCalendar
                {...TWO_WEEKS}
                payments={payments}
                chosen={chosen}
                onChoose={nothing}
              />
            </div>
          </Specimen>
        ))}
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
        <Specimen state='Before the payments are known'>
          <div data-sample='payment-calendar-waits'>
            <PaymentCalendar {...TWO_WEEKS} payments={NO_PAYMENTS} onChoose={nothing} waits />
          </div>
        </Specimen>
      </div>
    </Chapter>
  );
}
