import {useState} from 'react';

import {Button} from '@/components/core/button';
import {FullPageMessage} from '@/components/core/full-page-message';
import {rateLimitDescription} from '@/components/shared/load-failure';

type CantOpenProps = {
  error: unknown;
  onTryAgain: () => Promise<unknown>;
};

export function CantOpen({error, onTryAgain}: CantOpenProps) {
  const [isTrying, setIsTrying] = useState(false);
  const rateLimit = navigator.onLine ? rateLimitDescription(error) : undefined;
  const reason = navigator.onLine
    ? (rateLimit ?? "It isn't answering right now. Try again in a moment.")
    : "You're offline. Connect to the internet, then try again.";
  const tryAgain = async () => {
    setIsTrying(true);
    try {
      await onTryAgain();
    } finally {
      setIsTrying(false);
    }
  };
  return (
    <main>
      <FullPageMessage
        title={rateLimit ? "Couldn't open Wisp" : "Can't reach Wisp"}
        detail={reason}
        action={
          <Button
            width='content'
            busy={isTrying}
            busyLabel='Trying again…'
            onClick={() => void tryAgain()}
          >
            Try again
          </Button>
        }
      />
    </main>
  );
}
