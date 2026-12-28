import type {UseQueryResult} from '@tanstack/react-query';
import type {BankTransactionBulkCategoryPreview, BankTransactionCategory} from '@wisp/contracts';
import {useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {PreviewRow} from '@/components/core/preview-row';
import {Switch} from '@/components/core/switch';
import {formatBankTransactionCategory} from '@/features/banking/utils/formatters';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {realText, withoutIbans} from '@/utils/account-numbers';
import {cn} from '@/utils/cn';
import {formatCount} from '@/utils/count';
import {signedAmount} from '@/utils/format-currency';

import {shortDate} from '../../utils/lines';
import {CategoryChoiceMark, ChosenCategory} from '../details/category-step';
import {type BulkDraft, similarToChange} from './bulk-draft';
import {Scope} from './scope';

type Similar = BankTransactionBulkCategoryPreview['transactions'];

function similarDetail(rows: Similar, total: number) {
  const merchants = new Set(rows.map((row) => realText(row.displayDescription))).size;
  if (total === 0) return 'None from these merchants';
  return `${formatCount(total)} more from ${merchants === 1 ? 'this merchant' : 'these merchants'}`;
}

export function BulkReviewStep({
  draft,
  preview,
  onIncludeSimilar,
}: {
  draft: BulkDraft & {category: BankTransactionCategory};
  preview: UseQueryResult<BankTransactionBulkCategoryPreview, Error>;
  onIncludeSimilar: (included: boolean) => void;
}) {
  const failure = useHeldFailure(preview);
  const [last, setLast] = useState(preview.data);
  if (preview.data && preview.data !== last) setLast(preview.data);
  const listed = failure ? undefined : (preview.data ?? last);
  const {transactions: similar = [], total = 0} = listed ?? {};
  const older = total - similar.length;
  const changing = similarToChange(draft, listed);
  return (
    <div className='flex flex-col'>
      <ChosenCategory category={draft.category}>
        <Scope draft={draft} selected={preview.data?.selected} />
      </ChosenCategory>
      <div className='mt-2 grid border-t border-rule *:col-start-1 *:row-start-1'>
        <div
          className={cn(failure && 'invisible')}
          inert={failure !== undefined || undefined}
          aria-busy={preview.isPending || undefined}
        >
          <Switch
            label='Include similar transactions'
            detail={preview.isPending ? undefined : similarDetail(similar, total)}
            waitsFor={preview.isPending ? 'Looking for them' : undefined}
            checked={draft.includesSimilar && (preview.isPending || similar.length > 0)}
            disabled={preview.isPending || similar.length === 0}
            onCheckedChange={onIncludeSimilar}
          />
        </div>
        {failure && (
          <FailedLoad size='line' title="Couldn't find similar transactions" failure={failure} />
        )}
      </div>
      {changing.length > 0 && (
        <div
          aria-busy={preview.isPending || undefined}
          className={cn('transition-opacity duration-change', preview.isPending && 'opacity-50')}
        >
          <ul aria-label='Similar transactions'>
            {changing.map((row) => (
              <li key={row.id}>
                <PreviewRow
                  leading={<CategoryChoiceMark category={row.category} size='preview' />}
                  title={withoutIbans(row.displayDescription)}
                  detail={[
                    shortDate(row.date, true),
                    row.category ? formatBankTransactionCategory(row.category) : 'Uncategorized',
                    row.action === 'RECHECK' ? 'Categorized again automatically' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  value={signedAmount(Number(row.amount), row.currency)}
                />
              </li>
            ))}
          </ul>
          {older > 0 && (
            <p className='pt-2 text-detail text-ink-quiet'>
              {`Only the newest ${formatCount(similar.length)} can change at once. ${formatCount(older)} older ${older === 1 ? 'one stays as it is' : 'ones stay as they are'}.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
