import type {BankTransaction} from '@wisp/contracts';
import {Circle, CircleCheck} from 'lucide-react';
import {Fragment, type KeyboardEvent, type MouseEvent, type ReactNode} from 'react';

import {WordsBone} from '@/components/core/line-bone';
import {Row, RowLink} from '@/components/core/row';
import {CategoryMark, PaymentMark} from '@/features/banking/components/merchant-mark';
import {RowSigns} from '@/features/banking/components/row-signs';
import {drawTransaction, shownCategoryOf} from '@/features/banking/components/transaction-drawing';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {hasSigns} from '@/features/banking/utils/spoken-signs';
import {type SecondAmount} from '@/features/banking/utils/transaction-lines';
import {useLongPress} from '@/hooks/use-long-press';
import type {OpenerLink} from '@/hooks/use-opener';
import {cn} from '@/utils/cn';

import {shortDate} from '../utils/lines';

export type RowPicking = {
  active: boolean;
  isLocked: boolean;
  isPicked: (id: string) => boolean;
  toggle: (id: string, options?: {range?: boolean; from?: HTMLElement}) => void;
};

type Dated = {withYear: boolean; onSecondLine?: boolean; standsOut?: boolean};
type TransactionRowProps = {
  transaction: BankTransaction;
  account: string | null;
  isAccountAwaited: boolean;
  withoutCategory?: boolean;
  second?: SecondAmount;
  dated: false | Dated;
} & (
  | {
      link: OpenerLink;
      open?: undefined;
      picking?: undefined;
      isNextPicked?: undefined;
      onOpen?: undefined;
    }
  | {
      link?: undefined;
      open: boolean;
      picking?: RowPicking;
      isNextPicked?: boolean;
      onOpen: (id: string, trigger: HTMLButtonElement) => void;
    }
);

const QUICK_PICK =
  'hit-area focus-inside pointer-events-auto grid size-full place-items-center rounded-full [&_svg]:icon-stroke';

const rowAround = (part: HTMLElement) => part.closest('li')!.querySelector('button')!;

export function TransactionRow({
  transaction,
  account,
  isAccountAwaited,
  withoutCategory = false,
  second,
  dated,
  link,
  open = false,
  picking,
  isNextPicked,
  onOpen,
}: TransactionRowProps) {
  const title = resolveBankTransactionDisplayTitle(transaction);
  const isPicked = picking?.isPicked(transaction.id) ?? false;
  const picked = picking?.active ? isPicked : undefined;
  const date = dated ? shortDate(transaction.date, dated.withYear) : null;
  const longPress = useLongPress((held) =>
    picking?.toggle(transaction.id, {from: rowAround(held)}),
  );
  const shownCategory = shownCategoryOf(transaction, withoutCategory);

  const shownDate = dated && (
    <span className={cn(dated.standsOut && 'font-medium text-ink')}>{date}</span>
  );
  const drawn = drawTransaction({
    transaction,
    account,
    isAccountAwaited,
    withoutCategory,
    second,
    ...(dated && (dated.onSecondLine ? {dateInDetail: shownDate} : {dateBefore: date})),
  });
  const categoryCell = shownCategory && (
    <Fragment key='category'>
      {!withoutCategory && <CategoryMark transaction={transaction} size='cell' />}
      <span data-testid='ledger-row-category'>{shownCategory}</span>
    </Fragment>
  );
  const accountCell = account && (
    <span key='account' data-testid='ledger-row-account'>
      {isAccountAwaited ? <WordsBone>{account}</WordsBone> : account}
    </span>
  );
  const [firstCell, secondCell] = [categoryCell, accountCell].filter(Boolean);
  const drawing = {
    ...drawn,
    leading: (
      <span
        className={cn(
          'contents',
          picking?.active
            ? '*:invisible'
            : picking &&
                'group-has-[[role=checkbox]:focus-visible]/item:*:invisible pointer-fine:group-hover/item:*:invisible',
        )}
      >
        <PaymentMark transaction={transaction} />
      </span>
    ),
    ...(!(dated && dated.onSecondLine) && {
      signs: hasSigns(transaction) && <RowSigns transaction={transaction} tagsAs='label' />,
      lead: shownDate ? <span aria-hidden>{shownDate}</span> : undefined,
      detail: firstCell && drawn.detail,
      cells: firstCell ? ([firstCell, secondCell] satisfies [ReactNode, ReactNode]) : undefined,
    }),
  };

  const click = (event: MouseEvent<HTMLButtonElement>) => {
    if (longPress.endsLongPress()) return;
    if (picking?.active) picking.toggle(transaction.id, {range: event.shiftKey});
    else onOpen?.(transaction.id, event.currentTarget);
  };
  const pickByMark = (event: MouseEvent<HTMLElement>) => {
    if (longPress.endsLongPress()) return;
    picking?.toggle(transaction.id, {
      range: event.shiftKey,
      from: rowAround(event.currentTarget),
    });
  };
  const pickWithKeys = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!picking || !event.shiftKey || event.key !== ' ') return;
    event.preventDefault();
    if (event.type === 'keydown' && !event.repeat)
      picking.toggle(transaction.id, {range: picking.active, from: event.currentTarget});
  };

  return (
    <li
      data-testid={`bank-transaction-row-${transaction.id}`}
      data-picked-row={picked || undefined}
      data-joins-next={(picked && isNextPicked) || undefined}
      data-presses-row={picking && ''}
      className={cn(
        'group/item @container/rows relative min-h-row data-joins-next:[--fill-radius-bottom:0px] [[data-picked-row]+&]:data-picked-row:[--fill-radius-top:0px]',
        picking && 'pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]',
      )}
      {...(picking && longPress.handlers)}
    >
      {link ? (
        <RowLink look='list' {...drawing} {...link} data-transaction-row />
      ) : (
        <Row
          selected={open}
          aria-pressed={picked}
          data-picked={picked || undefined}
          aria-disabled={(picking?.active && picking.isLocked) || undefined}
          aria-keyshortcuts={picking ? 'Shift+Space' : undefined}
          onClick={click}
          onKeyDown={pickWithKeys}
          onKeyUp={pickWithKeys}
          {...drawing}
          data-transaction-row
        />
      )}
      {picking && (
        <span
          className={cn(
            'pointer-events-none absolute top-1/2 left-0 grid size-mark -translate-y-1/2',
            dated &&
              'text-date @min-phone/rows:left-[calc(var(--lead-width)+var(--spacing-row-gap))]',
          )}
        >
          <button
            type='button'
            role='checkbox'
            aria-checked={isPicked}
            aria-label={`Select ${title}`}
            aria-disabled={picking.isLocked || undefined}
            tabIndex={picking.active ? -1 : undefined}
            onClick={pickByMark}
            className={cn(
              QUICK_PICK,
              isPicked ? 'text-paper [&_svg]:fill-action' : 'text-ink-quiet',
              picking.active && (isPicked ? '[&_svg]:p-picked-inset' : '[&_svg]:p-unpicked-inset'),
              picking.active ? '[&_svg]:size-full' : '[&_svg]:size-glyph',
              !picking.active &&
                'opacity-0 focus-visible:opacity-100 pointer-coarse:hidden pointer-fine:group-hover/item:opacity-100',
            )}
          >
            {isPicked ? <CircleCheck aria-hidden /> : <Circle aria-hidden />}
          </button>
          {!picking.active && (
            <span
              aria-hidden
              onClick={pickByMark}
              className='pointer-events-auto hit-area size-full pointer-fine:hidden'
            />
          )}
        </span>
      )}
    </li>
  );
}
