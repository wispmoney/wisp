import {RotateCcw} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {describeFailure} from '@/components/shared/load-failure';
import {cn} from '@/utils/cn';

export type Failure = {error: unknown; retry: () => unknown};

const FOCUSABLE = 'a[href], button:not(:disabled), [tabindex="0"]';

function nextFocusable(from: HTMLElement) {
  const all = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)];
  return all.find(
    (element) =>
      !from.contains(element) &&
      from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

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
  const alert = useRef<HTMLDivElement>(null);
  const {offline, description} = describeFailure(failure.error);
  const retry = async () => {
    const shown = alert.current!;
    const section = shown.closest('section');
    const next = nextFocusable(shown);
    let movedOn = false;
    const onFocus = (event: FocusEvent) => {
      if (!shown.contains(event.target as Node)) movedOn = true;
    };
    document.addEventListener('focusin', onFocus);
    setRetrying(true);
    try {
      await failure.retry();
    } finally {
      setRetrying(false);
    }
    requestAnimationFrame(() => {
      document.removeEventListener('focusin', onFocus);
      if (shown.isConnected || movedOn) return;
      const inSection = section?.isConnected && section.querySelector<HTMLElement>(FOCUSABLE);
      (inSection || next)?.focus({preventScroll: true});
    });
  };
  return (
    <div
      ref={alert}
      role='alert'
      className={cn('flex flex-col items-start gap-1 font-text', className)}
    >
      <p className='text-copy text-ink'>{offline ? "You're offline" : title}</p>
      {description && <p className='text-detail text-ink-quiet'>{description}</p>}
      <Button
        variant='text'
        icon={<RotateCcw />}
        busy={retrying}
        busyLabel='Trying again…'
        data-home-focus='retry'
        onClick={() => void retry()}
      >
        Try again
      </Button>
    </div>
  );
}
