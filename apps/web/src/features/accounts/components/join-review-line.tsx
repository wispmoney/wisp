import {Link2} from 'lucide-react';

import {Button} from '@/components/core/button';
import {formatCount} from '@/utils/count';

import {BankLine} from './bank-line';

export function JoinReviewLine({
  connectionId,
  count,
  onReview,
}: {
  connectionId: string;
  count: number;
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
      {count === 1
        ? '1 account may be a duplicate'
        : `${formatCount(count)} accounts may be duplicates`}
    </BankLine>
  );
}
