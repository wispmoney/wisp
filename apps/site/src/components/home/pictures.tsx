import type {BankTransactionCategory} from '@wisp/contracts';
import {ArrowRight, Check, FileText, Landmark, MessageCircle} from 'lucide-react';
import type {CSSProperties, ReactNode} from 'react';

import {BrandSymbol} from '@/components/core/brand-symbol';
import {Figure, FigureRoom} from '@/components/core/figure';
import {Mark} from '@/components/core/mark';
import {PreviewRow} from '@/components/core/preview-row';
import {
  categoryColour,
  categoryLabel,
  categoryMark,
} from '@/features/banking/utils/bank-transaction-category-meta';
import {cn} from '@/utils/cn';

import type {homeFigures} from '../../home-figures';
import {centsInEuros, dayInWords, monthInWords, shortMonth} from '../../words';

type Figures = ReturnType<typeof homeFigures>;
type Spent = Figures['newest'][number];

const at = (seconds: number) => ({'--at': `${seconds.toFixed(2)}s`}) as CSSProperties;
const moneyOut = (cents: number) => centsInEuros(-cents);

const PaymentMark = ({category}: {category: BankTransactionCategory}) => {
  const {icon: Icon, tone} = categoryMark(category);
  return <Mark solid size='preview' icon={<Icon />} tone={tone} />;
};

const Panel = ({className, children}: {className?: string; children: ReactNode}) => (
  <div className={cn('site-picture rounded-site-panel border border-rule bg-paper p-5', className)}>
    {children}
  </div>
);

const Arriving = ({spent, from}: {spent: Spent[]; from: number}) =>
  spent.map(({name, category, date, cents}, index) => (
    <div
      key={name}
      data-arrives
      style={at(from + index * 0.29)}
      className='mb-1.5 rounded-site-row bg-surface px-4 last:mb-0'
    >
      <PreviewRow
        leading={<PaymentMark category={category} />}
        title={name}
        detail={`${categoryLabel(category)} · ${dayInWords(date)}`}
        value={moneyOut(cents)}
      />
    </div>
  ));

export const SyncPicture = ({newest}: Pick<Figures, 'newest'>) => (
  <div className='site-picture'>
    <div className='mx-auto mb-6 flex w-2/3 items-center gap-3 text-ink-soft'>
      <Landmark className='size-7.5 icon-stroke' />
      <span className='relative flex-1 overflow-hidden py-1'>
        <span className='block site-wire' />
        <span data-passes className='absolute inset-y-0 left-0 w-full'>
          <span className='mx-auto block size-2 rounded-full bg-action' />
        </span>
      </span>
      <BrandSymbol size='link' />
    </div>
    <Arriving spent={newest} from={0.33} />
  </div>
);

export const FilePicture = ({newest}: Pick<Figures, 'newest'>) => (
  <div className='@container site-picture'>
    <div className='relative mr-[12%] -rotate-4 overflow-hidden rounded-site-sheet bg-site-sheet px-4.5 pt-4 pb-7 text-detail text-ink-soft'>
      <span data-scans className='absolute inset-x-0 top-0 h-0.5 bg-action' />
      <span className='flex items-center gap-2 border-b border-ink-quiet pb-2 text-ink'>
        <FileText className='size-4.5 icon-stroke' />
        statement.csv
      </span>
      {newest.map(({name, date, cents}) => (
        <span key={name} className='mt-1.5 flex gap-3 tabular-nums'>
          <span className='whitespace-nowrap @max-2xs:hidden'>{date}</span>
          <span className='min-w-0 flex-1 truncate uppercase'>{name}</span>
          <span>{(-cents / 100).toFixed(2)}</span>
        </span>
      ))}
    </div>
    <div className='relative -mt-4'>
      <Arriving spent={newest} from={0.74} />
    </div>
  </div>
);

const Swapped = ({before, after, from}: {before: ReactNode; after: ReactNode; from: number}) => (
  <span className='grid justify-items-end *:col-start-1 *:row-start-1'>
    <span data-leaves style={at(from)}>
      {before}
    </span>
    <span data-arrives style={at(from + 0.17)}>
      {after}
    </span>
  </span>
);

export const SortingPicture = ({sorting}: Pick<Figures, 'sorting'>) => {
  const {name, date, account, cents, uncategorized, chosen} = sorting;
  const label = categoryLabel(chosen.category);
  const both = uncategorized.before + chosen.before;
  const shares = {
    '--before': uncategorized.before / both,
    '--after': uncategorized.after / both,
    backgroundColor: 'var(--color-ink-quiet)',
  } as CSSProperties;
  return (
    <Panel>
      <PreviewRow
        leading={
          <Swapped
            from={0.81}
            before={<PaymentMark category='NEEDS_REVIEW' />}
            after={<PaymentMark category={chosen.category} />}
          />
        }
        title={name}
        detail={`${dayInWords(date)} · ${account}`}
        value={moneyOut(cents)}
      />
      <div className='mt-2 mb-5 flex flex-wrap items-center justify-between gap-2 text-group text-ink-quiet'>
        Uncategorized
        <ArrowRight className='size-4 icon-stroke' />
        <span data-arrives style={at(0.3)} className='flex items-center gap-1.5 text-ink'>
          <Check className='size-4 icon-stroke' />
          {label}
        </span>
      </div>
      <div className='space-y-1.5 border-t border-rule pt-3.5 text-preview text-ink tabular-nums'>
        <div className='text-detail text-ink-quiet'>Last 30 days</div>
        {[
          {row: 'Uncategorized', ...uncategorized},
          {row: label, ...chosen},
        ].map(({row, before, after}) => (
          <div key={row} className='flex flex-wrap justify-between gap-x-3'>
            {row}
            <Swapped from={0.81} before={centsInEuros(before)} after={centsInEuros(after)} />
          </div>
        ))}
      </div>
      <div
        className='mt-3.5 h-1.75 overflow-hidden rounded-full'
        style={{backgroundColor: categoryColour(chosen.category)}}
      >
        <div data-share className='h-full' style={{...shares, ...at(0.89)}} />
      </div>
    </Panel>
  );
};

export const BillsPicture = ({bills, billsTotal}: Pick<Figures, 'bills' | 'billsTotal'>) => (
  <Panel>
    <div className='text-copy text-ink-quiet'>Next three bills</div>
    <FigureRoom longest={{text: centsInEuros(billsTotal)}} className='mt-1.5 mb-2 text-ink'>
      <Figure size='figure' longest={{text: centsInEuros(billsTotal)}}>
        {centsInEuros(billsTotal)}
      </Figure>
    </FigureRoom>
    <div className='divide-y divide-rule'>
      {bills.map(({name, category, due, cents}) => (
        <PreviewRow
          key={name}
          leading={<PaymentMark category={category} />}
          title={name}
          detail={`Expected ${dayInWords(due)}`}
          value={centsInEuros(cents)}
        />
      ))}
    </div>
  </Panel>
);

const toneOf = (category: BankTransactionCategory | null) =>
  (category && categoryColour(category)) ?? 'var(--color-ink-faint)';
const nameOf = (category: BankTransactionCategory | null) =>
  category ? categoryLabel(category) : 'Other';

export const YearPicture = ({year}: Pick<Figures, 'year'>) => {
  const highest = Math.max(...year.months.map(({total}) => total));
  const total = centsInEuros(year.total);
  return (
    <div className='@container w-full text-ink'>
      <div className='text-detail text-ink-quiet'>
        {monthInWords(year.from)} to {monthInWords(year.to)}
      </div>
      <FigureRoom longest={{text: total}} className='mt-1.5 mb-5'>
        <Figure size='figure' longest={{text: total}}>
          {total}
        </Figure>
      </FigureRoom>
      <div className='flex gap-[2%]'>
        {year.months.map(({month, total: spent, parts}, index) => (
          <div key={month} className='month-name flex min-w-0 flex-1 flex-col items-center gap-2'>
            <div className='flex h-site-columns w-full items-end border-b border-rule'>
              <div
                data-grows
                className='flex w-full flex-col-reverse gap-px overflow-hidden rounded-t-site-column'
                style={{height: `${(spent / highest) * 100}%`, ...at(0.12 + index * 0.066)}}
              >
                {parts.map((cents, part) => (
                  <span
                    key={year.parts[part]!.category}
                    style={{flex: cents, backgroundColor: toneOf(year.parts[part]!.category)}}
                  />
                ))}
              </div>
            </div>
            <span className='text-axis text-ink-quiet'>{shortMonth(month)}</span>
          </div>
        ))}
      </div>
      <div className='mt-5 grid gap-x-8 gap-y-1.5 text-group text-ink-soft @md:grid-cols-2'>
        {year.parts.map(({category, cents}) => (
          <div key={category} className='flex items-center gap-2'>
            <span
              className='size-2.25 shrink-0 rounded-xs'
              style={{backgroundColor: toneOf(category)}}
            />
            <span className='min-w-0 flex-1'>{nameOf(category)}</span>
            <span className='text-ink tabular-nums'>{centsInEuros(cents)}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const End = ({children}: {children: ReactNode}) => (
  <span className='flex flex-col items-center gap-2.5 text-detail text-ink [&_svg]:size-symbol-link [&_svg]:icon-stroke'>
    {children}
  </span>
);

export const AssistantPicture = ({
  groceries: {month, cents},
  question,
}: Pick<Figures, 'groceries'> & {question: string}) => (
  <div className='site-picture'>
    <div className='mx-auto flex max-w-64 items-center gap-3'>
      <End>
        <MessageCircle />
        Your AI app
      </End>
      <span className='flex-1 text-center text-detail text-ink-quiet'>
        Reads only
        <span className='mt-1 block site-wire' />
      </span>
      <End>
        <BrandSymbol size='link' />
        Wisp
      </End>
    </div>
    <div className='my-8 text-center font-display text-site-asked text-balance text-ink'>
      {question}
    </div>
    <div className='rounded-site-row bg-surface px-4'>
      <PreviewRow
        leading={<PaymentMark category='GROCERIES' />}
        title='Groceries'
        detail={monthInWords(month)}
        value={centsInEuros(cents)}
      />
    </div>
  </div>
);
