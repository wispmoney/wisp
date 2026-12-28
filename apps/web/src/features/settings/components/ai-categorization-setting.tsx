import {useState} from 'react';

import {TextLink} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {Switch} from '@/components/core/switch';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useIsOnline} from '@/hooks/use-connection';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {offlineReason} from '@/utils/offline-reason';

import {useAiAllowance} from '../api/use-ai-allowance';
import {SETTING_SAVE_FAILED, useUpdateAiCategorization} from '../api/use-patch-account';

const ON = 'The AI chooses a category for new transactions.';
const OFF = 'Off. New transactions stay uncategorized until you choose their category.';

export function AiCategorizationSetting() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const {updateAiCategorization, isPending} = useUpdateAiCategorization();
  const online = useIsOnline();
  const failure = useFailureInPlace(SETTING_SAVE_FAILED);
  const [asked, setAsked] = useState<boolean>();
  const on = asked ?? currentAccount?.aiCategorizationEnabled !== false;

  const save = async (next: boolean) => {
    const report = failure.attempt();
    setAsked(next);
    try {
      await updateAiCategorization(next);
    } catch (error) {
      report(error);
    } finally {
      setAsked(undefined);
    }
  };

  return (
    <>
      <Switch
        label='Categorize with AI'
        detail={on ? ON : OFF}
        lineRoom={OFF}
        checked={on}
        saving={isPending}
        whyOff={online || isPending ? undefined : offlineReason('save')}
        failure={failure.inPlace}
        onCheckedChange={(next) => void save(next)}
      />
      {on && <AiAllowance />}
    </>
  );
}

function AiAllowance() {
  const allowance = useAiAllowance();
  const failure = useHeldFailure(allowance);
  const waiting = useGetBankTransactionReviewCounts().reviewCounts?.waiting ?? 0;
  const {data} = allowance;
  return (
    <div className='border-t border-rule py-3.5 font-text text-detail text-balance text-ink-quiet'>
      {failure && (
        <FailedLoad size='line' isInRow title="Couldn't load your allowance" failure={failure} />
      )}
      {!failure && !data && (
        <>
          <span className='sr-only'>Loading your allowance</span>
          <WordBone words='10,000 of 10,000 transactions left.' />
        </>
      )}
      {data && (
        <p>
          {`${data.left.toLocaleString()} of ${data.max.toLocaleString()} transactions left. It refills by ${data.dailyRefill.toLocaleString()} a day.`}
        </p>
      )}
      {waiting > 0 && (
        <TextLink to='/transactions' search={{waiting: true}}>
          {`${waiting.toLocaleString()} waiting`}
        </TextLink>
      )}
    </div>
  );
}
