import {Link} from '@tanstack/react-router';

import {Button} from '@/components/ui/button';
import {Progress} from '@/components/ui/progress';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {wasToasted} from '@/utils/api';

import {useAiAllowance} from '../api/use-ai-allowance';
import {SettingsRow} from './settings-group';

export function AiAllowanceRow() {
  const {data: allowance, error} = useAiAllowance();
  const waiting = useGetBankTransactionReviewCounts().reviewCounts?.waiting ?? 0;

  return (
    <SettingsRow
      label='AI allowance'
      value={
        allowance
          ? `${allowance.left.toLocaleString()} of ${allowance.max.toLocaleString()} ${allowance.max === 1 ? 'transaction' : 'transactions'} left. It refills by ${allowance.dailyRefill.toLocaleString()} a day.`
          : error && !wasToasted(error) && "Couldn't load your allowance."
      }
      data-testid='ai-allowance'
    >
      {allowance && (
        <Progress
          value={allowance.left}
          max={allowance.max}
          aria-label='AI allowance left'
          className='mt-2'
        />
      )}
      {waiting > 0 && (
        <Button variant='link' asChild className='mt-1 h-auto p-0'>
          <Link to='/transactions' search={{waiting: true}}>
            {`${waiting.toLocaleString()} waiting`}
          </Link>
        </Button>
      )}
    </SettingsRow>
  );
}
