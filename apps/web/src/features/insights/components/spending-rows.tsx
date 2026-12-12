import {Link, type NavigateOptions} from '@tanstack/react-router';
import type {ReactNode} from 'react';

import {Bone, LoadingLabel, TextBone} from '@/features/dashboard/components/loading';
import {signed, wholeCents} from '@/features/dashboard/utils/format';
import {cn} from '@/utils/cn';
import {keepInPlace} from '@/utils/page-scroller';

import type {SpendingChange as Change} from '../utils/spending-changes';
import {SPENDING_LINK, SPENDING_ROW} from '../utils/spending-row-classes';
import {shareLabel} from '../utils/spending-slices';
import {SpendingChange} from './spending-change';

/** One category's, merchant's or tag's spending in the period. */
export type SpendingRow = {
  key: string;
  label: string;
  cents: number;
  icon: ReactNode;
  change: Change | null;
  link: NavigateOptions;
  /** Set where the row opens details beside the list: whether they are open. */
  selected?: boolean;
};

export function SpendingList({columns = 2, children}: {columns?: 1 | 2; children: ReactNode}) {
  return (
    <ul
      className={cn(
        'grid grid-cols-1 [&>li]:border-border/60 [&>li+li]:border-t',
        columns === 2 && '@4xl:grid-cols-2 @4xl:gap-x-6 @4xl:[&>li:nth-child(2)]:border-t-0',
      )}
    >
      {children}
    </ul>
  );
}

export function SpendingListRow({
  row: {label, cents, icon, change, link, selected},
  currency,
  share,
  active = false,
  onActive,
  wrap = false,
}: {
  row: SpendingRow;
  currency: string | null;
  /** Its part of the donut; left out where rows overlap. */
  share?: number;
  active?: boolean;
  onActive?: (active: boolean) => void;
  /** Lets a long name take a second line, where the owner wrote it and its end can tell it apart. */
  wrap?: boolean;
}) {
  return (
    <li>
      <Link
        {...link}
        onClick={(event) => {
          if (selected !== undefined) keepInPlace(event.currentTarget);
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') onActive?.(true);
        }}
        onPointerLeave={() => onActive?.(false)}
        onFocus={() => onActive?.(true)}
        onBlur={() => onActive?.(false)}
        className={cn(
          SPENDING_LINK,
          selected && 'wash-selection hover:wash-selection-hover',
          active && !selected && 'wash-hover',
        )}
      >
        {icon}
        <span className='min-w-0'>
          <span
            dir='auto'
            className={cn(
              'text-body',
              wrap ? 'line-clamp-2 text-left wrap-anywhere' : 'block truncate',
            )}
          >
            {label}
          </span>
          {share !== undefined && cents > 0 && (
            <span className='block numeric text-body-small text-muted-foreground'>
              {shareLabel(share)}
            </span>
          )}
        </span>
        <span className='text-right numeric'>
          <span className='block text-body'>
            {cents < 0 ? signed(cents, currency) : wholeCents(cents, currency)}
          </span>
          {change && (
            <span className='block text-body-small text-muted-foreground'>
              {change.isNew ? 'New' : <SpendingChange cents={change.cents} currency={currency} />}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

export function SpendingListLoading({
  count,
  columns,
  rowClassName,
  label,
}: {
  count: number;
  columns?: 1 | 2;
  /** Where the loaded rows are not the size of a {@link SpendingListRow}. */
  rowClassName?: string;
  label: string;
}) {
  return (
    <div aria-busy='true'>
      <LoadingLabel>{label}</LoadingLabel>
      <SpendingList columns={columns}>
        {Array.from({length: count}, (_, index) => (
          <li key={index} aria-hidden='true' className={cn(SPENDING_ROW, rowClassName)}>
            <Bone className='size-9 rounded-full' />
            <span className='min-w-0'>
              <span className='block text-body'>
                <TextBone className={index % 3 === 1 ? 'w-[11em]' : 'w-[8em]'} />
              </span>
              <span className='block text-body-small'>
                <TextBone className={rowClassName ? 'w-[9em]' : 'w-[2.5em]'} />
              </span>
            </span>
            <span className='text-body'>
              <TextBone className='w-[4em]' />
            </span>
          </li>
        ))}
      </SpendingList>
    </div>
  );
}
