import {Link} from '@tanstack/react-router';

import {SwitchRow} from '@/components/shared/switch-row';
import {Button} from '@/components/ui/button';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {SentenceBone} from '@/features/dashboard/components/loading';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {wasToasted} from '@/utils/api';

import {useAiAllowance} from '../api/use-ai-allowance';
import {useUpdateAiCategorization} from '../api/use-patch-account';

export function AiCategorizationSetting() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const {updateAiCategorization, isPending} = useUpdateAiCategorization();
  const on = currentAccount?.aiCategorizationEnabled !== false;
  const {data: allowance, error} = useAiAllowance();
  const waiting = useGetBankTransactionReviewCounts().reviewCounts?.waiting ?? 0;

  const allowanceLine = () => {
    if (allowance)
      return `${allowance.left.toLocaleString()} of ${allowance.max.toLocaleString()} transactions left. It refills by ${allowance.dailyRefill.toLocaleString()} a day.`;
    if (error) return wasToasted(error) ? undefined : "Couldn't load your allowance.";
    return (
      <SentenceBone>10,000 of 10,000 transactions left. It refills by 100 a day.</SentenceBone>
    );
  };

  return (
    <SwitchRow
      flush
      label='Categorize with AI'
      status={
        on
          ? allowanceLine()
          : 'Off. New transactions stay uncategorized until you choose their category.'
      }
      action={
        on &&
        waiting > 0 && (
          <Button variant='link' asChild className='h-auto w-fit px-2 py-0'>
            <Link to='/transactions' search={{waiting: true}}>
              {`${waiting.toLocaleString()} waiting`}
            </Link>
          </Button>
        )
      }
      checked={on}
      disabled={isPending}
      onCheckedChange={updateAiCategorization}
      data-testid='ai-categorization-row'
      switchTestId='ai-categorization-switch'
    />
  );
}
