import {RotateCw} from 'lucide-react';
import * as React from 'react';

import {FailedAt, describeFailure, failureKey} from '@/components/shared/load-failure';
import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';
import {cn} from '@/utils/cn';

type StateMessageProps = {
  tone?: 'empty' | 'error';
  size?: 'page' | 'section';
  icon: React.ElementType;
  title: string;
  description: React.ReactNode;
  detail?: React.ReactNode;
  /** The title's heading level; a page's only state is its `h1`. */
  titleAs?: 'h1' | 'h2' | 'h3';
  previewRows?: boolean;
  className?: string;
  children?: React.ReactNode;
};

export function StateMessage({
  tone = 'empty',
  size = 'page',
  icon: Icon,
  title,
  description,
  detail,
  titleAs,
  previewRows = false,
  className,
  children,
}: StateMessageProps) {
  const Title = titleAs ?? (size === 'page' ? 'h2' : 'h3');
  const body = (
    <div className='flex items-start gap-4'>
      <span
        aria-hidden='true'
        className={cn(
          'grid shrink-0 place-items-center rounded-full border',
          size === 'page' ? 'size-10 [&_svg]:size-5' : 'size-9 [&_svg]:size-4.5',
          tone === 'error'
            ? 'border-destructive/30 bg-destructive/10 text-destructive'
            : 'border-transaction-tile-border bg-transaction-tile text-transaction-tile-foreground',
        )}
      >
        <Icon strokeWidth={2} />
      </span>
      <div className='min-w-0 flex-1 pt-0.5'>
        <Title
          className={cn(
            'text-balance',
            size === 'page' ? 'text-card-title' : 'text-body leading-snug font-medium',
          )}
        >
          {title}
        </Title>
        <p className='mt-0.5 max-w-[60ch] text-body-small text-pretty break-words text-muted-foreground'>
          {description}
        </p>
        {detail ? (
          <p className='mt-2 font-mono text-label break-all text-muted-foreground'>{detail}</p>
        ) : null}
        {children ? <div className='mt-4 flex flex-wrap gap-2'>{children}</div> : null}
      </div>
    </div>
  );

  if (size === 'section') return <div className={cn('py-2', className)}>{body}</div>;
  return (
    <Card className={cn('overflow-hidden p-4', previewRows && 'pb-0', className)}>
      {body}
      {previewRows ? <PreviewRows /> : null}
    </Card>
  );
}

/** Three still rows in the 60px transaction-row shape, fading out; they never pulse, so they don't read as loading. */
function PreviewRows() {
  return (
    <div
      aria-hidden='true'
      className='-mx-4 mt-6 border-t [mask-image:linear-gradient(to_bottom,black_30%,transparent)]'
    >
      {[62, 48, 55].map((width) => (
        <div key={width} className='flex h-15 items-center gap-3 border-b px-4 last:border-b-0'>
          <span className='size-9 shrink-0 rounded-full border border-dashed border-muted-foreground/40' />
          <span className='grid flex-1 gap-1.5'>
            <span className='h-2.5 rounded-full bg-muted' style={{width: `${width * 0.6}%`}} />
            <span className='h-2 rounded-full bg-muted/70' style={{width: `${width * 0.3}%`}} />
          </span>
          <span className='h-2.5 w-14 rounded-full bg-muted' />
        </div>
      ))}
    </div>
  );
}

type LoadErrorStateProps = {
  title: string;
  error: unknown;
  onRetry: () => unknown;
  size?: StateMessageProps['size'];
  className?: string;
  children?: React.ReactNode;
};

export function LoadErrorState({
  title,
  error,
  onRetry,
  size = 'page',
  className,
  children,
}: LoadErrorStateProps) {
  const [isRetrying, setIsRetrying] = React.useState(false);
  const failure = describeFailure(error);

  const retry = async () => {
    setIsRetrying(true);
    try {
      await onRetry();
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <div role='alert' className={className}>
      <StateMessage
        tone='error'
        size={size}
        icon={failure.icon}
        title={failure.offline ? "You're offline" : title}
        description={failure.description}
        detail={
          failure.code ? (
            <>
              {failure.code} ·{' '}
              {/* Each failure brings a new error, also from a refetch or a new request the state stays mounted for. */}
              <FailedAt key={failureKey(error)} />
            </>
          ) : undefined
        }
      >
        <Button
          variant='outline'
          size={size === 'section' ? 'sm' : 'default'}
          disabled={isRetrying}
          onClick={() => void retry()}
        >
          {isRetrying ? (
            <PendingLabel>Trying again…</PendingLabel>
          ) : (
            <>
              <RotateCw aria-hidden='true' />
              Try again
            </>
          )}
        </Button>
        {children}
      </StateMessage>
    </div>
  );
}
