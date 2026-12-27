import {useCallback, useEffect} from 'react';

import {useFailureReport} from '@/hooks/use-failure-report';

import {useSettingsForm} from './use-settings-form';

export function useFormFailure(message: string) {
  const {isLive} = useSettingsForm();
  const {failed, trackOpen, attempt: attemptAt} = useFailureReport(message);
  useEffect(() => trackOpen(true), [trackOpen]);
  const attempt = useCallback(() => {
    const report = attemptAt();
    return (error: unknown) => {
      if (!isLive()) trackOpen(false);
      report(error);
    };
  }, [attemptAt, isLive, trackOpen]);
  return {text: failed && message, room: [message] as const, attempt};
}
