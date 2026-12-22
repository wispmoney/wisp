import {useState} from 'react';

import {Button} from './button';

export function FailedRead({text, onRetry}: {text: string; onRetry: () => Promise<unknown>}) {
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };
  return (
    <p role='alert' className='py-3.5 font-text text-message text-pretty text-ink-soft'>
      {text}
      <Button variant='inline' busy={retrying} onClick={() => void retry()}>
        Try again
      </Button>
    </p>
  );
}
