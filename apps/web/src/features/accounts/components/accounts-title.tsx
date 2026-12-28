import {useRouter} from '@tanstack/react-router';
import {ArrowLeft, CircleAlert} from 'lucide-react';

import {Button} from '@/components/core/button';
import {IconLink} from '@/components/core/icon-button';
import {PageTitle} from '@/components/core/page-title';
import {useWide} from '@/components/core/use-wide';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import type {Money} from '@/features/banking/utils/account-groups';
import {formatMoney} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

export const ATTENTION_ID = 'accounts-attention';

const showAttention = () =>
  document.getElementById(ATTENTION_ID)?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start',
  });

function BackToHome() {
  const {history} = useRouter();
  return (
    <IconLink
      variant='soft'
      label='Back to Home'
      icon={<ArrowLeft />}
      to='/'
      onClick={(event) => {
        if (opensNewTab(event) || !history.location.state.isFromHome) return;
        event.preventDefault();
        history.back();
      }}
    />
  );
}

export function AccountsTitle({
  attention,
  total,
  showTotal,
}: {
  attention: number;
  total: Money | null;
  showTotal: boolean;
}) {
  const wide = useWide();
  return (
    <>
      {!wide && <BackToHome />}
      <div className='min-w-0 max-wide:@container max-wide:flex-1'>
        <div className='flex items-center gap-row-gap max-wide:[--text-title-fit:min(var(--text-title),(100cqi-1rem-var(--spacing-row-gap))/3.95)]'>
          <PageTitle tabIndex={-1} data-details-fallback>
            Accounts
          </PageTitle>
          {attention > 0 && (
            <Button
              variant='text'
              tone='ink'
              icon={<CircleAlert aria-hidden className='text-attention' />}
              onClick={showAttention}
            >
              <span className='@max-[11rem]:sr-only'>{attention}</span>
              <span className='max-wide:sr-only'>
                {attention === 1 ? ' bank needs attention' : ' banks need attention'}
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
