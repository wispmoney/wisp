import {useEffect, useRef} from 'react';

import {useFailureReport} from '@/hooks/use-failure-report';
import {isReportedElsewhere} from '@/utils/api';

export function useClosesWhileBusy({
  asked,
  open,
  failed,
  onClose,
}: {
  asked: string;
  open: boolean;
  failed: string;
  onClose: () => void;
}) {
  const {inPlace, giveWay, trackShown, attempt} = useFailureReport(failed);
  const shown = useRef<string | undefined>(undefined);
  useEffect(() => {
    shown.current = open ? asked : undefined;
    return () => {
      shown.current = undefined;
    };
  }, [asked, open]);

  const close = () => {
    giveWay();
    onClose();
  };
  const run = async (action: () => Promise<unknown>) => {
    trackShown(true);
    const report = attempt();
    try {
      await action();
      if (shown.current === asked) close();
    } catch (error) {
      trackShown(shown.current === asked);
      if (!isReportedElsewhere(error)) report(error);
    }
  };
  return {failure: inPlace, close, run};
}
