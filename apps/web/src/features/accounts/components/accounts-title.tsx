import {CircleAlert} from 'lucide-react';

import {Button} from '@/components/core/button';
import {PageTitle} from '@/components/core/page-title';
import {useWide} from '@/components/core/use-wide';
import {BackLink} from '@/components/shared/back-link';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import {URGENT_LOOK, type banksInNeed} from '@/features/banking/utils/account-freshness';
import type {Money} from '@/features/banking/utils/account-groups';
import {formatCount} from '@/utils/count';
import {formatMoney} from '@/utils/money';

export const ATTENTION_ID = 'accounts-attention';

const showAttention = () =>
  document.getElementById(ATTENTION_ID)?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start',
  });

export function AccountsTitle({
  attention,
  total,
  showTotal,
}: {
  attention: ReturnType<typeof banksInNeed>;
  total: Money | null;
  showTotal: boolean;
}) {
  const wide = useWide();
  return (
    <>
      {!wide && <BackLink label='Back to Home' to='/' />}
      <div className='min-w-0 max-wide:@container max-wide:flex-1'>
        <div className='flex items-center gap-row-gap'>
          <PageTitle besideSign tabIndex={-1} data-details-fallback>
            Accounts
          </PageTitle>
          {attention.count > 0 && (
            <Button
              variant='text'
              tone='ink'
              icon={<CircleAlert aria-hidden className={URGENT_LOOK[attention.tone]} />}
              onClick={showAttention}
            >
              <span className='@max-sign-count:sr-only'>{formatCount(attention.count)}</span>
              <span className='max-wide:sr-only'>
                {attention.count === 1 ? ' bank needs attention' : ' banks need attention'}
              </span>
            </Button>
          )}
        </div>
      </div>
      <div className='-mr-1.5 ml-auto flex shrink-0 items-center gap-3'>
        {wide && total && (
          <span
            aria-hidden
            data-shown={showTotal || undefined}
            data-total={formatMoney(total.amount, total.currency)}
            data-testid='accounts-header-total'
            className='pointer-events-none font-text text-amount whitespace-nowrap text-ink tabular-nums opacity-0 transition-opacity duration-change after:content-[attr(data-total)] data-shown:opacity-100 short:hidden'
          />
        )}
        <AddDataButton />
      </div>
    </>
  );
}
