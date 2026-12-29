import {useEffect, useState} from 'react';

export function useNow(alsoAt?: number) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (alsoAt === undefined || now >= alsoAt) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(1, alsoAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [alsoAt, now]);

  return now;
}
