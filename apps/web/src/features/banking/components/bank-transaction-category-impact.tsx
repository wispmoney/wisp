import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionCategoryImpact,
} from '@wisp/contracts';
import {ArrowRight, Check, ChevronRight, Minus, Sparkles} from 'lucide-react';
import {useEffect, useId, useMemo, useRef, useState} from 'react';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {ScrollArea} from '@/components/ui/scroll-area';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {useUpdateBankTransactionCategory} from '../api/use-update-bank-transaction-category';
import {
  formatBankTransactionCategory,
  formatBankTransactionDate,
  toBankTransactionCategory,
} from '../utils/formatters';
import type {CategoryDraft} from './bank-transaction-category-draft';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {MerchantLogoTile} from './merchant-logo-tile';

type ImpactRow = BankTransactionCategoryImpact['transactions'][number];

type BankTransactionCategoryImpactStepProps = {
  transaction: Pick<BankTransaction, 'id' | 'displayDescription' | 'category' | 'merchantLogoUrl'>;
  draft: CategoryDraft;
  onDone: () => void;
};

// A row's checkbox draws its own focus outline, so the row only takes the hover wash.
const ROW_INTERACTION = 'hover:wash-hover';
const TICKED_ROW = 'wash-selection hover:wash-selection-hover';

// A long target ("Move newest 100 to Taxes and government") wraps; the footer's equal rows keep the three actions one height.
const FOOTER_BUTTON = 'h-full min-h-8 py-1 text-center whitespace-normal';

const tickState = (ticked: number, total: number): boolean | 'indeterminate' => {
  if (ticked === total) return true;
  if (ticked === 0) return false;
  return 'indeterminate';
};

const rowDate = (row: ImpactRow) =>
  formatBankTransactionDate(row.transactionDate ?? row.bookingDate);

function Checkbox({
  checked,
  onCheckedChange,
  label,
}: {
  checked: boolean | 'indeterminate';
  onCheckedChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <CheckboxPrimitive.Root
      checked={checked}
      onCheckedChange={(value) => onCheckedChange(value === true)}
      aria-label={label}
      className='peer h-4 w-4 shrink-0 rounded-sm border border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground'
    >
      <CheckboxPrimitive.Indicator className='flex items-center justify-center text-current'>
        {checked === 'indeterminate' ? (
          <Minus className='h-4 w-4' />
        ) : (
          <Check className='h-4 w-4' />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

function CategoryChip({category}: {category: string | null}) {
  return (
    <span className='inline-flex min-w-0 items-center gap-1.5 text-body font-medium text-foreground'>
      <BankTransactionCategoryIcon
        category={toBankTransactionCategory(category)}
        className='size-5'
        iconClassName='size-3'
        data-testid='category-icon'
      />
      <span className='min-w-0 wrap-anywhere'>{formatBankTransactionCategory(category)}</span>
    </span>
  );
}

function RecheckChip() {
  return (
    <span className='inline-flex items-center gap-1.5 text-body font-medium text-foreground'>
      <span
        aria-hidden='true'
        data-testid='category-icon'
        className='inline-flex size-5 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground'
      >
        <Sparkles className='size-3' strokeWidth={1.8} />
      </span>
      AI re-checks
    </span>
  );
}

/**
 * "Shopping → Travel". The arrow stays with the target, so a wrapped swap reads "Shopping" / "→ Travel".
 * An AI re-check has no known target, so it shows no arrow: "Shopping · AI re-checks".
 */
function Swap({from, to}: {from: string | null; to: BankTransactionCategory | null}) {
  return (
    <span className='inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
      <CategoryChip category={from} />
      {to ? (
        <span className='inline-flex min-w-0 items-center gap-2'>
          <ArrowRight aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
          <CategoryChip category={to} />
        </span>
      ) : (
        <span className='inline-flex min-w-0 items-center gap-2'>
          <span aria-hidden='true' className='text-muted-foreground'>
            ·
          </span>
          <RecheckChip />
        </span>
      )}
    </span>
  );
}

function SwapGroup({
  from,
  to,
  rows,
  selected,
  noun,
  logoUrl,
  onToggle,
}: {
  from: string | null;
  to: BankTransactionCategory | null;
  rows: ImpactRow[];
  selected: Set<string>;
  noun: (count: number) => string;
  logoUrl: string | null;
  onToggle: (ids: string[], selected: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const ticked = rows.filter(({id}) => selected.has(id)).length;
  const state = tickState(ticked, rows.length);
  const fromLabel = formatBankTransactionCategory(from);
  const toLabel = to ? formatBankTransactionCategory(to) : 'AI re-checks';
  const ids = rows.map(({id}) => id);

  return (
    <li className='overflow-hidden rounded-md border'>
      <label
        className={cn(
          'grid min-h-15 cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 px-3 py-2',
          ROW_INTERACTION,
          state === true && TICKED_ROW,
        )}
      >
        <Checkbox
          checked={state}
          onCheckedChange={(on) => onToggle(ids, on)}
          label={`${fromLabel} to ${toLabel}`}
        />
        <Swap from={from} to={to} />
      </label>
      <button
        type='button'
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`${rows.length} ${fromLabel} ${noun(rows.length)}`}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'flex min-h-11 w-full items-center gap-3 border-t px-3 text-left text-body-small text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
          ROW_INTERACTION,
        )}
      >
        <ChevronRight
          aria-hidden='true'
          className={cn(
            'size-4 shrink-0 transition-transform motion-reduce:transition-none',
            open && 'rotate-90',
          )}
        />
        <span>
          <span className='numeric'>
            {ticked === rows.length ? rows.length : `${ticked} of ${rows.length}`}
          </span>
          <span> {noun(rows.length)}</span>
        </span>
      </button>
      {open && (
        <ul id={listId} className='divide-y border-t'>
          {rows.map((row) => (
            <li key={row.id}>
              <label
                className={cn(
                  'grid min-h-15 cursor-pointer grid-cols-[auto_2.25rem_minmax(0,1fr)] items-center gap-3 px-3 py-2',
                  ROW_INTERACTION,
                  selected.has(row.id) && TICKED_ROW,
                )}
              >
                <Checkbox
                  checked={selected.has(row.id)}
                  onCheckedChange={(on) => onToggle([row.id], on)}
                  label={`${row.displayDescription}, ${rowDate(row)}, ${formatCurrency(Number(row.amount), row.currency)}`}
                />
                <MerchantLogoTile
                  transaction={{
                    merchantLogoUrl: logoUrl,
                    category: row.category,
                    cashFlowTreatment: 'EXPENSE',
                  }}
                />
                {/* The amount shares the name's line, so the date below always has the full width. */}
                <span className='min-w-0'>
                  <span className='flex flex-wrap items-baseline justify-between gap-x-3 text-body'>
                    {/* Wraps in full: these rows don't open, and a name's end can be what tells two apart. */}
                    <span className='min-w-0 wrap-anywhere'>{row.displayDescription}</span>
                    {/* An amount wider than the row breaks rather than running past its edge. */}
                    <span className='max-w-full min-w-0 [&>span]:wrap-anywhere [&>span]:whitespace-normal'>
                      <CurrencyAmount amount={Number(row.amount)} currency={row.currency} />
                    </span>
                  </span>
                  <span className='block text-body-small whitespace-nowrap text-muted-foreground'>
                    {rowDate(row)}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function BankTransactionCategoryImpactStep({
  transaction,
  draft: {category, impact},
  onDone,
}: BankTransactionCategoryImpactStepProps) {
  const {updateBankTransactionCategory, isPending} = useUpdateBankTransactionCategory();
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const onConfirm = async (applyToTransactionIds: string[]) => {
    try {
      await updateBankTransactionCategory({id: transaction.id, category, applyToTransactionIds});
      onDone();
    } catch {
      // The mutation toast reports the error; keep the step and its selection so the owner can retry.
    }
  };
  const onCancel = onDone;
  useEffect(() => headingRef.current?.focus({preventScroll: true}), []);
  // Captured on the window, ahead of the sheet's own Escape, so Escape leaves this step and keeps the panel open; while
  // the save runs it does neither.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      if (!isPending) onCancel();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isPending, onCancel]);
  // Held from opening: the saved transaction reaches the cache before the dialog closes.
  const [from] = useState(transaction.category);
  const rows = impact.transactions;
  const [selected, setSelected] = useState(() => new Set(rows.map(({id}) => id)));
  const groups = useMemo(() => {
    const byFrom = new Map<string | null, ImpactRow[]>();
    for (const row of rows) byFrom.set(row.category, [...(byFrom.get(row.category) ?? []), row]);
    return [...byFrom.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [rows]);
  const toggle = (ids: string[], on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const recheck = impact.action === 'RECHECK';
  // The server decides what the other rows get; it can differ from the category just picked.
  const applied = impact.category ?? category;
  const target = formatBankTransactionCategory(applied);
  // Rows match by merchant, not by text, so name it only when every row reads the same.
  const sameName = rows.every((row) => row.displayDescription === transaction.displayDescription);
  const name = sameName ? transaction.displayDescription : 'matching';
  const word = rows.every((row) => Number(row.amount) < 0) ? 'payment' : 'transaction';
  const noun = (count: number) => (count === 1 ? word : `${word}s`);
  const shown = rows.length;
  const capped = impact.total > shown;
  const others = capped ? `the newest ${shown} of ${impact.total}` : `${shown}`;
  const count = selected.size;
  const all = count === shown;
  const scope = capped ? 'newest' : 'all';
  const confirmLabel = () => {
    if (isPending) return <PendingLabel>Saving…</PendingLabel>;
    if (recheck && all) return `Re-check ${scope} ${count}`;
    if (recheck) return `Re-check ${count}`;
    if (all) return `Move ${scope} ${count} to ${target}`;
    return `Move ${count} to ${target}`;
  };

  return (
    <section
      aria-labelledby={titleId}
      data-testid='category-impact'
      className='flex min-h-0 flex-1 flex-col'
    >
      {/*
        The list keeps about two rows (one closed group), so a short window or large text never squeezes it to
        nothing: past that the whole step scrolls.
      */}
      <div className='flex min-h-0 flex-col overflow-y-auto overscroll-contain'>
        <header className='grid shrink-0 gap-2 border-b p-5'>
          <h2
            id={titleId}
            ref={headingRef}
            tabIndex={-1}
            className='text-section-title wrap-anywhere focus-visible:outline-none'
          >
            {recheck
              ? `Let AI re-check ${others} other ${sameName ? `${name} ` : ''}${noun(shown)}?`
              : `Move other ${name} ${noun(2)} to ${target} too?`}
          </h2>
          <p className='flex flex-wrap items-center gap-x-2 gap-y-1 text-body-small text-muted-foreground'>
            <span>This {noun(1)} moves</span>
            <Swap from={from} to={category} />
          </p>
        </header>
        <p className='shrink-0 px-5 pt-5 pb-3 text-body-small wrap-anywhere text-muted-foreground'>
          {recheck
            ? 'Each can end up in a different category.'
            : `${others.charAt(0).toUpperCase()}${others.slice(1)} other ${sameName ? `${name} ` : ''}${noun(shown)} can follow:`}
        </p>
        <ScrollArea
          type='auto'
          data-testid='category-impact-body'
          className='grid min-h-28 grid-rows-[minmax(0,1fr)] [&_[data-radix-scroll-area-viewport]>div]:block!'
        >
          <div className='@container px-5 pb-5'>
            <fieldset disabled={isPending} className='min-w-0'>
              <legend className='sr-only'>Other {noun(2)} to change</legend>
              <ul className='space-y-2'>
                {groups.map(([from, groupRows]) => (
                  <SwapGroup
                    key={from ?? 'none'}
                    from={from}
                    to={recheck ? null : applied}
                    rows={groupRows}
                    selected={selected}
                    noun={noun}
                    logoUrl={transaction.merchantLogoUrl}
                    onToggle={toggle}
                  />
                ))}
              </ul>
            </fieldset>
            {capped && (
              <p className='mt-3 text-body-small text-muted-foreground'>
                The {impact.total - shown} older {noun(impact.total - shown)} stay as they are.
              </p>
            )}
          </div>
        </ScrollArea>
      </div>
      {/* Stacked: the rail and the sheet are narrow, so the primary action comes first and takes the width. */}
      <footer className='grid shrink-0 auto-rows-[1fr] gap-2 border-t p-5'>
        <Button
          disabled={isPending || count === 0}
          className={FOOTER_BUTTON}
          onClick={() => void onConfirm(rows.filter(({id}) => selected.has(id)).map(({id}) => id))}
        >
          {confirmLabel()}
        </Button>
        <Button
          variant='outline'
          disabled={isPending}
          className={FOOTER_BUTTON}
          onClick={() => void onConfirm([])}
        >
          Just this one
        </Button>
        <Button variant='ghost' disabled={isPending} className={FOOTER_BUTTON} onClick={onCancel}>
          Cancel
        </Button>
      </footer>
    </section>
  );
}
