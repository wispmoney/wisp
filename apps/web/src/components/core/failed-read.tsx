import {useState} from 'react';

import {Button} from './button';

export function FailedRead({text, onRetry}: {text: string; onRetry: () => Promise<unknown>}) {
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(1);
  const retry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
      setAttempt((last) => last + 1);
    }
  };
  return (
    <p className='py-3.5 font-text text-message text-pretty text-ink-soft'>
      <span key={attempt} role='alert'>
        {text}
      </span>
      <Button variant='inline' busy={retrying} onClick={() => void retry()}>
        Try again
      </Button>
    </p>
  );
}
