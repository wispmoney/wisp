import {useCallback, useEffect, useRef, useState} from 'react';

import {useFailureReport} from '@/hooks/use-failure-report';
import {isUnconfirmed} from '@/utils/unconfirmed-write';

import {useSettingsForm} from './use-settings-form';

export type FormFailure = Pick<ReturnType<typeof useFormFailure>, 'inPlace' | 'attempt'>;

export function useFormFailure(
  messages: Parameters<typeof useFailureReport>[0],
  entered: unknown,
  textOf?: (error: unknown) => string,
) {
  const {isLive} = useSettingsForm();
  const {inPlace, giveWay, trackOpen, attempt: attemptAt} = useFailureReport(messages);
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
    return (error: unknown) => {
      if (isUnconfirmed(error)) wasUnconfirmed.current = true;
      if (!isLive()) trackOpen(false);
      attemptAt(textOf?.(error))(error);
    };
  }, [attemptAt, giveWay, isLive, textOf, trackOpen]);
  return {inPlace, attempt, mayHaveSaved};
}
