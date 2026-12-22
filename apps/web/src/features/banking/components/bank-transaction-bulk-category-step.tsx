import type {
  BankTransactionBulkCategoryPreview,
  BankTransactionBulkCategoryScope,
  BankTransactionBulkSelection,
  BankTransactionCategory,
} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import {useEffect, useId, useRef, useState} from 'react';
import {toast} from 'sonner';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {PendingLabel} from '@/components/shared/pending-label';
import {Alert, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {ScrollArea} from '@/components/ui/scroll-area';
import {wasToasted} from '@/utils/api';

import {useUpdateBulkCategory} from '../api/use-bulk-category';
import {
  NO_CHANGES,
  UNCONFIRMED_SAVE,
  UnconfirmedSaveError,
  saveFailure,
} from '../api/use-correction-attempt';
import {useEscapeBeforeSheet} from '../use-escape-before-sheet';
import {formatBankTransactionCategory, formatBankTransactionCompactDate} from '../utils/formatters';
import {MerchantLogoTile} from './merchant-logo-tile';

export type BulkCategoryDraft = {
  selection: BankTransactionBulkSelection;
  category: BankTransactionCategory;
  preview: BankTransactionBulkCategoryPreview;
};

type PreviewRow = BankTransactionBulkCategoryPreview['transactions'][number];

function payeesOf(rows: PreviewRow[]) {
  const names = [...new Set(rows.map((row) => row.displayDescription))];
  return names.length <= 2 ? names.join(' and ') : 'these payees';
}

export function BulkCategoryStep({
  draft: {selection, category, preview},
  onDone,
  onCancel,
}: {
  draft: BulkCategoryDraft;
  onDone: () => void;
  onCancel: () => void;
}) {
  const {unconfirmed, repeat, start, isPending} = useUpdateBulkCategory();
  const [refused, setRefused] = useState(false);
  const [saving, setSaving] = useState<BankTransactionBulkCategoryScope | null>(null);
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus({preventScroll: true}), []);
  const shownRef = useRef(true);
  useEffect(() => {
    shownRef.current = true;
    return () => {
      shownRef.current = false;
    };
  }, []);
  useEscapeBeforeSheet(onCancel, isPending);

  const label = formatBankTransactionCategory(category);
  const selected = preview.selected;
  const rows = preview.transactions;
  const all = selected + rows.length;
  const older = preview.total - rows.length;

  const apply = async (scope: BankTransactionBulkCategoryScope) => {
    setRefused(false);
    setSaving(scope);
    try {
      const {updated} = await (unconfirmed
        ? repeat(unconfirmed)
        : start({...selection, category, scope}));
      toast.success(updated > 0 ? `Changed ${updated} to ${label}` : NO_CHANGES);
      onDone();
    } catch (error) {
      if (wasToasted(error)) return;
      if (shownRef.current) setRefused(!(error instanceof UnconfirmedSaveError));
      else
        toast.error(
          saveFailure(error, "Couldn't save the categories. Nothing changed. Try again."),
        );
    } finally {
      setSaving(null);
    }
  };
  const isLocked = (scope: BankTransactionBulkCategoryScope) =>
    isPending || (unconfirmed !== null && unconfirmed.scope !== scope);
  const busy = (scope: BankTransactionBulkCategoryScope) =>
    isPending && saving === scope ? <PendingLabel>Saving…</PendingLabel> : null;

  return (
    <section
      aria-labelledby={titleId}
      data-testid='bulk-category-step'
      className='flex min-h-0 flex-1 flex-col'
    >
      <ScrollArea
        type='auto'
        className='grid min-h-0 grid-rows-[minmax(0,1fr)] [&_[data-radix-scroll-area-viewport]>div]:block! [&>[data-radix-scroll-area-viewport]]:min-h-0 [&>[data-radix-scroll-area-viewport]]:overscroll-contain'
      >
        <header className='grid gap-1 border-b p-5'>
          <h2
            id={titleId}
            ref={headingRef}
            tabIndex={-1}
            className='text-section-title wrap-anywhere focus-visible:outline-none'
          >
            <span>
              Change <span className='numeric'>{selected}</span>
            </span>{' '}
            to {label}?
          </h2>
          <p className='text-body-small wrap-anywhere text-muted-foreground'>
            {rows.length > 0
              ? `${preview.total} more from ${payeesOf(rows)} can change too:`
              : 'No other transactions from these payees.'}
          </p>
        </header>
        {rows.length > 0 && (
          <div className='p-5 pt-3'>
            <ul aria-label='Other transactions from these payees' className='divide-y'>
              {rows.map((row) => (
                <li
                  key={row.id}
                  className='grid min-h-15 grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-3 py-2'
                >
                  <MerchantLogoTile
                    transaction={{
                      merchantLogoUrl: null,
                      category: row.category,
                      cashFlowTreatment: Number(row.amount) < 0 ? 'EXPENSE' : 'INCOME',
                    }}
                  />
                  <span className='min-w-0'>
                    <span className='flex flex-wrap items-baseline justify-between gap-x-3 text-body'>
                      <span className='min-w-0 wrap-anywhere'>{row.displayDescription}</span>
                      <span className='whitespace-nowrap'>
                        <CurrencyAmount amount={Number(row.amount)} currency={row.currency} />
                      </span>
                    </span>
                    <span className='block text-body-small text-muted-foreground'>
                      {formatBankTransactionCompactDate(row.date)} ·{' '}
                      {formatBankTransactionCategory(row.category)}
                      {row.action === 'RECHECK' && ' · AI re-checks'}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {older > 0 && (
              <p className='mt-3 text-body-small text-muted-foreground'>
                The {older} older {older === 1 ? 'one stays as it is' : 'ones stay as they are'}.
              </p>
            )}
          </div>
        )}
      </ScrollArea>
      <footer className='grid shrink-0 gap-2 border-t p-5'>
        {(refused || (unconfirmed && !isPending)) && (
          <Alert variant='destructive' role='alert'>
            <CircleAlert aria-hidden='true' />
            <AlertTitle>
              {unconfirmed ? UNCONFIRMED_SAVE : "Couldn't save the categories"}
            </AlertTitle>
            <AlertDescription>
              {unconfirmed ? 'Try again.' : 'Nothing changed. Try again.'}
            </AlertDescription>
          </Alert>
        )}
        {rows.length > 0 ? (
          <div className='grid grid-cols-2 gap-2'>
            <Button
              variant='outline'
              disabled={isLocked('SELECTED')}
              onClick={() => void apply('SELECTED')}
            >
              {busy('SELECTED') ?? (
                <span>
                  {selected === 1 ? (
                    'Just this one'
                  ) : (
                    <>
                      Just these <span className='numeric'>{selected}</span>
                    </>
                  )}
                </span>
              )}
            </Button>
            <Button disabled={isLocked('ALL')} onClick={() => void apply('ALL')}>
              {busy('ALL') ?? (
                <span>
                  Change all <span className='numeric'>{all}</span>
                </span>
              )}
            </Button>
          </div>
        ) : (
          <Button disabled={isPending} onClick={() => void apply('SELECTED')}>
            {busy('SELECTED') ?? (
              <span>
                Change <span className='numeric'>{selected}</span>
              </span>
            )}
          </Button>
        )}
        <Button variant='ghost' disabled={isPending} onClick={onCancel}>
          Cancel
        </Button>
      </footer>
    </section>
  );
}
