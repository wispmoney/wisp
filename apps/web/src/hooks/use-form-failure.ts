import {useCallback, useEffect, useRef, useState} from 'react';

import {isUnconfirmed} from '@/utils/unconfirmed-write';

import {useFailureReport} from './use-failure-report';

type FormFailureOptions = {isLive: () => boolean; textOf?: (error: unknown) => string};

export function useFormFailure(
  messages: Parameters<typeof useFailureReport>[0],
  entered: unknown,
  {isLive, textOf}: FormFailureOptions,
) {
  const {inPlace, giveWay, trackOpen, attempt: attemptAt} = useFailureReport(messages, {isLive});
  useEffect(() => trackOpen(true), [trackOpen]);

  const now = JSON.stringify(entered);
  const [before, setBefore] = useState(now);
  if (now !== before) {
    setBefore(now);
    giveWay();
  }

  const wasUnconfirmed = useRef(false);
  const mayHaveSaved = useCallback(() => wasUnconfirmed.current, []);
  const attempt = useCallback(() => {
    giveWay();
    return (error: unknown, known?: Parameters<ReturnType<typeof attemptAt>>[1]) => {
      if (isUnconfirmed(error)) wasUnconfirmed.current = true;
      attemptAt(textOf?.(error))(error, known);
    };
  }, [attemptAt, giveWay, textOf]);
  return {inPlace, attempt, mayHaveSaved};
}
