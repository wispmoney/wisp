import {useEffect, useState} from 'react';

export const RESEND_WAIT_SECONDS = 60;
export const LINK_SENT = 'Link sent';
const WAIT_MS = RESEND_WAIT_SECONDS * 1000;
const SAYS_SENT_MS = 3000;

export function useSendAgain() {
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const past = now - (sentAt ?? 0);
  const waits = sentAt !== null && past < WAIT_MS;

  useEffect(() => {
    if (!waits) return;
    const tick = setTimeout(() => setNow(Date.now()), 1000 - (past % 1000));
    return () => clearTimeout(tick);
  }, [past, waits]);

  const noteSent = () => {
    const answered = Date.now();
    setSentAt(answered);
    setNow(answered);
  };
  return {
    noteSent,
    waits,
    isSent: sentAt !== null,
    saysSent: waits && past < SAYS_SENT_MS,
    secondsLeft: Math.ceil((WAIT_MS - past) / 1000),
  };
}
