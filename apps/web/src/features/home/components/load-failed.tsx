import {RotateCcw} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {describeFailure} from '@/components/shared/load-failure';
import {cn} from '@/utils/cn';

export type Failure = {error: unknown; retry: () => unknown};

export function LoadFailed({
  title,
  failure,
  className,
}: {
  title: string;
  failure: Failure;
  className?: string;
}) {
  const [retrying, setRetrying] = useState(false);
  const {offline, description} = describeFailure(failure.error);
  const retry = async () => {
    setRetrying(true);
    try {
      await failure.retry();
    } finally {
      setRetrying(false);
    }
  };
  return (
    <div role='alert' className={cn('flex flex-col items-start gap-1 font-text', className)}>
      <p className='text-copy text-ink'>{offline ? "You're offline" : title}</p>
      {description && <p className='text-detail text-ink-quiet'>{description}</p>}
      <Button
        variant='text'
        icon={<RotateCcw />}
        busy={retrying}
        busyLabel='Trying again…'
        onClick={() => void retry()}
      >
        Try again
      </Button>
    </div>
  );
}
