import {Dumbbell, House, ShoppingBasket, Tv, Zap} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import type {DayAmount} from '@/components/core/day-amount';
import {DayGrid} from '@/components/core/day-grid';
import {LogoMark, Mark} from '@/components/core/mark';
import {
  type DayPayments,
  PaymentCalendar,
  type PaymentDay,
} from '@/components/core/payment-calendar';
import {formatCompactMoney, formatMoney, formatWholeMoney} from '@/utils/money';

import {Chapter, ForcedWithin, Specimen} from './parts';
import {type SampleLogo, sampleLogoUrl} from './sample-logos';

const ICONS = [Zap, House, Tv, Dumbbell, ShoppingBasket];
const LOGOS: SampleLogo[] = ['stripes', 'diamond', 'steps', 'moons', 'corner'];
const FROM = '2026-06-16';
const TODAY = '2026-06-18';
const TO = '2026-07-17';

function amountOf(value: number, sign = '', estimated = false): DayAmount {
  const whole = `${sign}${formatWholeMoney(value, 'EUR')}`;
  const bare = `${sign}${formatWholeMoney(value, null)}`;
  const short = (currency: string | null, digits: number) =>
    `${sign}${formatCompactMoney(value, currency, digits)}`;
  const about = `about ${whole}`;
  return {
    texts: {
      exact: estimated ? about : `${sign}${formatMoney(value, 'EUR')}`,
      rounded: estimated ? about : whole,
      whole,
      bare,
      compact: value < 10_000 ? whole : short('EUR', 1),
      signShort: value < 1000 ? whole : short('EUR', 1),
      bareCompact: value < 10_000 ? bare : short(null, 1),
      bareShort: value < 10_000 ? bare : short(null, 0),
      bareThousands: value < 1000 ? bare : short(null, 1),
    },
  };
}

const iconMarks = (count: number) =>
  Array.from({length: count}, (_, index) => {
    const Icon = ICONS[index % ICONS.length];
    return <Mark key={index} solid size='cell' icon={<Icon />} />;
  });
const logoMarks = (logos: SampleLogo[]) =>
  logos.map((logo, index) => <LogoMark key={index} src={sampleLogoUrl(logo)} size='cell' />);
const logosFor = (count: number) =>
  logoMarks(Array.from({length: count}, (_, index) => LOGOS[index % LOGOS.length]));

const bills = (marks: ReactNode[], amount: DayAmount): DayPayments => ({marks, amount});
const income = (marks: ReactNode[], amount: DayAmount): DayPayments => ({
  marks,
  amount,
  incoming: true,
  quiet: true,
});

const dayWith = (kinds: DayPayments[], isLate = false): PaymentDay => ({
  kinds,
  isLate,
  spoken: `${kinds.map(({amount}) => amount?.texts.exact).join(', ')}${isLate ? ', late' : ''}`,
});
const due = (count: number, value: number, isLate = false) =>
  dayWith([bills(iconMarks(count), amountOf(value))], isLate);
const withLogos = (count: number, value: number, isLate = false) =>
  dayWith([bills(logosFor(count), amountOf(value))], isLate);

const PAYMENTS = new Map([
  ['2026-06-16', due(1, 77, true)],
  ['2026-06-18', due(1, 9.99)],
  ['2026-06-22', due(2, 55.11)],
  ['2026-06-25', due(3, 1240)],
  ['2026-07-01', due(12, 980.4)],
  ['2026-07-17', due(1, 30)],
]);

const WITH_LOGOS = new Map([
  ['2026-06-16', withLogos(1, 77, true)],
  ['2026-06-18', withLogos(1, 9.99)],
  ['2026-06-19', withLogos(2, 55.11)],
  ['2026-06-22', withLogos(3, 240)],
  ['2026-06-24', due(1, 18.5)],
  ['2026-06-26', withLogos(5, 980.4)],
  ['2026-06-30', dayWith([bills(logoMarks(['wide', 'transparent']), amountOf(20))])],
  ['2026-07-03', dayWith([bills(logoMarks(['white', 'small']), amountOf(24))])],
  ['2026-07-01', withLogos(12, 645.67)],
]);

const WITH_INCOME = new Map([
  ['2026-06-22', due(1, 139.45)],
  ['2026-06-23', dayWith([bills(iconMarks(1), amountOf(120, '', true))])],
  ['2026-06-24', dayWith([income(iconMarks(1), amountOf(268, '+'))])],
  [
    '2026-06-25',
    dayWith([
      bills(iconMarks(1), amountOf(139.45)),
      income(logoMarks(['stripes']), amountOf(780.55, '+')),
    ]),
  ],
  [
    '2026-06-26',
    dayWith([bills(iconMarks(4), amountOf(64)), income(iconMarks(1), amountOf(85, '+'))]),
  ],
]);
const LARGE = new Map([
  ['2026-06-22', due(1, 123_456.78)],
  ['2026-06-25', due(1, 55.11)],
]);

const RANGE = {label: 'Payment days', rows: {late: [FROM]}, to: TO, today: TODAY};
const TWO_WEEKS = {...RANGE, to: '2026-06-28'};
const LOW_ROWS = {late: [], due: ['2026-06-24']};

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
const TODAY_DUE = new Map([[TODAY, due(1, 9.99)]]);
const nothing = () => undefined;

function DaysDemo({chosen}: {chosen: number | null}) {
  const [day, setDay] = useState(chosen);
  return <DayGrid label='Day of the month' last={31} value={day} onValueChange={setDay} />;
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
            <div
              data-sample={`payment-calendar-today-${name}`}
              className='max-wide:max-w-72 max-wide:[--text-day:0.9rem]'
            >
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
        <Specimen state='Bills and income, on their own days and together, while Bills is open'>
          <div data-sample='payment-calendar-income'>
            <PaymentCalendar {...TWO_WEEKS} payments={WITH_INCOME} onChoose={nothing} />
          </div>
        </Specimen>
        <Specimen state='An amount too long for its day shortens all of them'>
          <div data-sample='payment-calendar-large'>
            <PaymentCalendar {...TWO_WEEKS} payments={LARGE} onChoose={nothing} />
          </div>
        </Specimen>
        <Specimen state='Nothing due in the first and the last week, then a payment that came since'>
          <div data-sample='payment-calendar-low'>
            <PaymentCalendar
              {...RANGE}
              to='2026-07-05'
              rows={LOW_ROWS}
              payments={TODAY_DUE}
              onChoose={nothing}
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
