import {useNavigate, useRouter} from '@tanstack/react-router';
import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';

import {biggestChange} from '../utils/spending-changes';
import {OTHER_SLICE, type SpendingSlice} from '../utils/spending-slices';
import {SpendingDonut} from './spending-donut';
import {
  SpendingList,
  SpendingListLoading,
  SpendingListRow,
  type SpendingRow,
} from './spending-rows';

/** Rows and a donut of the same split; pointing at either shows the other, and a slice opens what its row does. */
export function SpendingShares({
  name,
  rows,
  slices,
  total,
  currency,
  spending,
  comparison,
}: {
  name: string;
  rows: SpendingRow[];
  slices: SpendingSlice[];
  /** Cents every share is of. */
  total: number;
  currency: string | null;
  /** Undefined without it: the donut then names no biggest change. */
  spending: PeriodSpending | undefined;
  comparison: SpendingComparison;
}) {
  const [active, setActive] = useState<string | null>(null);
  const navigate = useNavigate();
  const router = useRouter();
  const sliceOf = (key: string) => (slices.some((slice) => slice.key === key) ? key : OTHER_SLICE);
  const linkOf = (key: string) => rows.find((row) => row.key === key)!.link;
  return (
    <ShareLayout
      donut={
        slices.length > 0 && (
          <SpendingDonut
            name={name}
            slices={slices}
            currency={currency}
            active={active && sliceOf(active)}
            onActive={setActive}
            biggest={spending ? biggestChange(rows, spending, comparison) : null}
            hrefOf={(key) => router.buildLocation(linkOf(key)).href}
            onOpen={(key) => void navigate(linkOf(key))}
          />
        )
      }
    >
      <SpendingList>
        {rows.map((row) => (
          <SpendingListRow
            key={row.key}
            row={row}
            currency={currency}
            share={row.cents / total}
            active={active === row.key}
            onActive={(shown) => setActive(shown ? row.key : null)}
          />
        ))}
      </SpendingList>
    </ShareLayout>
  );
}

/** The donut beside the rows where there is room for both, and over them where there is not. */
function ShareLayout({donut, children}: {donut: ReactNode; children: ReactNode}) {
  return (
    <div className='@container'>
      <div className='grid grid-cols-1 items-start gap-6 pt-4 @2xl:grid-cols-[13rem_minmax(0,1fr)] @2xl:gap-8'>
        <div className='mx-auto w-full max-w-52'>{donut}</div>
        {children}
      </div>
    </div>
  );
}

/** As many rows as this device last showed, so what follows them is where it will be. */
export function SpendingSharesLoading({count, label}: {count: number; label: string}) {
  return (
    <ShareLayout
      donut={
        <svg
          aria-hidden='true'
          viewBox='0 0 100 100'
          className='aspect-square w-full animate-pulse motion-reduce:animate-none'
        >
          <circle cx='50' cy='50' r='42' fill='none' stroke='var(--color-muted)' strokeWidth='11' />
        </svg>
      }
    >
      <SpendingListLoading count={count} shares label={label} />
    </ShareLayout>
  );
}
