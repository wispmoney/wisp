import {Link2} from 'lucide-react';

import {Button} from '@/components/core/button';
import {formatCount} from '@/utils/count';

import {BankLine} from './bank-line';
import {LineWords} from './line-words';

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
      <LineWords icon={<Link2 />} underMarks>
        {count === 1
          ? '1 account may be a duplicate'
          : `${formatCount(count)} accounts may be duplicates`}
      </LineWords>
    </BankLine>
  );
}
