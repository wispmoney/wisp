import {Link2} from 'lucide-react';

import {Button} from '@/components/core/button';
import {countLabel} from '@/utils/count-label';

import {BankLine} from './bank-line';

export function JoinReviewLine({
  connectionId,
  count,
  name,
  onReview,
}: {
  connectionId: string;
  count: number;
  name: string | undefined;
  onReview: (connectionId: string) => void;
}) {
  return (
    <BankLine
      data-testid='join-review-line'
      icon={<Link2 />}
      action={
        <Button
          variant='text'
          data-join-review={connectionId}
          onClick={() => onReview(connectionId)}
        >
          Review
        </Button>
      }
    >
      {name ?? countLabel(count, 'account')} may be here twice: synced and from files
    </BankLine>
  );
}
