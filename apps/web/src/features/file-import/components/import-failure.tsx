import {Columns3, FileX, RotateCw} from 'lucide-react';
import {useEffect, useRef} from 'react';

import {FailedAt, describeFailure, failureKey} from '@/components/shared/load-failure';
import {Alert, AlertAction, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';

import {type ImportFailure} from '../utils/refusal-copy';
import {scrollEndIntoScrollArea} from '../utils/scroll-area-scroll';
import {IMPORT_FAILED_TITLE} from './use-file-import';

const offersColumns = (failure: Extract<ImportFailure, {kind: 'refused'}>) =>
  failure.mapFile !== null && failure.code !== 'mapper_unavailable';

export function FailureAlert({failure, onRetry}: {failure: ImportFailure; onRetry: () => void}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) scrollEndIntoScrollArea(ref.current);
  }, [failure]);

  if (failure.kind === 'refused') {
    const offer = offersColumns(failure);
    const Icon = offer ? Columns3 : FileX;
    return (
      <Alert ref={ref} role='alert' variant={offer ? 'default' : 'destructive'}>
        <Icon aria-hidden='true' />
        <AlertTitle>{failure.title}</AlertTitle>
        <AlertDescription>{failure.description}</AlertDescription>
      </Alert>
    );
  }
  if (failure.kind === 'question' || failure.toasted) return null;
  const cause = describeFailure(failure.error);
  const Icon = cause.icon;
  return (
    <Alert ref={ref} role='alert' variant='destructive'>
      <Icon aria-hidden='true' />
      <AlertTitle>{cause.offline ? "You're offline" : IMPORT_FAILED_TITLE}</AlertTitle>
      <AlertDescription>
        {cause.description}
        {cause.code && (
          <span className='mt-1 block font-mono text-detail break-all'>
            {cause.code} · <FailedAt key={failureKey(failure)} />
          </span>
        )}
      </AlertDescription>
      <AlertAction>
        <Button variant='outline' size='sm' onClick={onRetry}>
          <RotateCw aria-hidden='true' />
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}
