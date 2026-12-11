import {Link} from '@tanstack/react-router';

import {PropertyRow} from '@/components/shared/property-list';
import {Button} from '@/components/ui/button';
import {Progress} from '@/components/ui/progress';
import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {wasToasted} from '@/utils/api';

import {useAiAllowance} from '../api/use-ai-allowance';

export function AiAllowanceRow() {
  const {data: allowance, error} = useAiAllowance();
  const waiting = useGetBankTransactionReviewCounts().reviewCounts?.waiting ?? 0;

  return (
    <PropertyRow label='AI allowance' align='start' data-testid='ai-allowance'>
      <div className='grid gap-2 py-1.5 max-sm:py-3 pointer-coarse:py-3'>
        <p className='text-body-small text-muted-foreground'>
          {allowance
            ? `${allowance.left.toLocaleString()} of ${allowance.max.toLocaleString()} transactions left. It refills by ${allowance.dailyRefill.toLocaleString()} a day.`
            : error && !wasToasted(error) && "Couldn't load your allowance."}
        </p>
        {allowance && (
          <Progress value={allowance.left} max={allowance.max} aria-label='AI allowance left' />
        )}
        {waiting > 0 && (
          <Button variant='link' asChild className='h-auto w-fit p-0'>
            <Link to='/transactions' search={{waiting: true}}>
              {`${waiting.toLocaleString()} waiting`}
            </Link>
          </Button>
        )}
      </div>
    </PropertyRow>
  );
}
