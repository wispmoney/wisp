import {FileText, Landmark} from 'lucide-react';

import {BrandSymbol} from '@/components/core/brand-symbol';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {centsToDecimal} from '@/utils/cents';

import {FIGURES_DAY, type homeFigures} from '../../home-figures';
import {centsInEuros, dayInWords, monthName} from '../../words';
import {RowPiece, ShopMark} from './piece';
import {startsAt} from './starts-at';

type Sorted = ReturnType<typeof homeFigures>['sorted'];
type PictureProps = {payments: Sorted};

const STATEMENT_LINES: Record<string, string> = {
  Lidl: 'LIDL 1043',
  Uber: 'UBR* PENDING',
  Netflix: 'NETFLIX.COM',
};

const Arriving = ({payments, from}: PictureProps & {from: number}) => (
  <div className='space-y-2'>
    {payments.map(({name, category, cents}, index) => (
      <RowPiece
        key={name}
        at={from + index * 0.25}
        leading={<ShopMark name={name} category={category} />}
        title={name}
        detail={categoryLabel(category)}
        value={centsInEuros(cents)}
      />
    ))}
  </div>
);

export const SyncPicture = ({payments}: PictureProps) => (
  <div className='mx-auto site-picture'>
    <div className='mx-auto mb-6.5 flex w-[70%] items-center gap-3.5 text-ink-soft [--spacing-symbol-link:2.5rem]'>
      <Landmark className='size-7.5 icon-stroke' />
      <span className='relative flex-1 overflow-hidden py-1'>
        <span className='block site-wire' />
        {payments.map(({name}, index) => (
          <span
            key={name}
            data-passes
            style={startsAt(index * 0.25)}
            className='absolute inset-y-0 left-0 w-full'
          >
            <span className='mx-auto block size-2 rounded-full bg-action' />
          </span>
        ))}
      </span>
      <BrandSymbol size='link' />
    </div>
    <Arriving payments={payments} from={0.35} />
  </div>
);

export const FilePicture = ({payments}: PictureProps) => (
  <div className='@container mx-auto site-picture'>
    <div className='relative mr-[14%] -rotate-4 overflow-hidden rounded-site-sheet px-site-piece-side pt-4 pb-15 text-detail site-paper'>
      <span data-scans className='absolute inset-x-0 top-0 h-0.5 bg-site-scan' />
      <span className='mb-2.5 flex items-center gap-2 border-b border-current/20 pb-2.5 font-semibold'>
        <FileText className='size-4.5 icon-stroke' />
        {monthName(FIGURES_DAY)} statement
      </span>
      {payments.map(({name, date, cents}) => (
        <span key={name} className='mt-1.5 flex gap-3 whitespace-nowrap tabular-nums'>
          <span className='@max-3xs:hidden'>{dayInWords(date)}</span>
          <span className='min-w-0 flex-1 truncate'>{STATEMENT_LINES[name]}</span>
          <span>{centsToDecimal(-cents)}</span>
        </span>
      ))}
    </div>
    <div className='relative -mt-12.5 ml-[12%]'>
      <Arriving payments={payments} from={0.4} />
    </div>
  </div>
);
