import {useCallback, useEffect} from 'react';

import {useFailureReport} from '@/hooks/use-failure-report';

import {useSettingsForm} from './use-settings-form';

export type FormFailure = ReturnType<typeof useFormFailure>;

export function useFormFailure(messages: Parameters<typeof useFailureReport>[0]) {
  const {isLive} = useSettingsForm();
  const {inPlace, giveWay, trackOpen, attempt: attemptAt} = useFailureReport(messages);
  useEffect(() => trackOpen(true), [trackOpen]);
  const attempt = useCallback(
    (said?: string) => {
      const report = attemptAt(said);
      return (error: unknown) => {
        if (!isLive()) trackOpen(false);
        report(error);
      };
    },
    [attemptAt, isLive, trackOpen],
  );
  return {inPlace, giveWay, attempt};
}
