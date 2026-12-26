import {useState} from 'react';

import {useIsInTime} from '@/hooks/use-is-in-time';

export function useInOrder(round: string, settled: boolean[]) {
  const [open, setOpen] = useState({round, upTo: 0});
  const opened = open.round === round ? open.upTo : 0;
  const waiting = settled.indexOf(false);
  const isInTime = useIsInTime(opened < settled.length && waiting >= 0 ? round : null);
  const untilWaiting = isInTime ? 0 : waiting;
  const reached = waiting < 0 ? settled.length : untilWaiting;
  const upTo = Math.max(opened, reached);
  if (open.round !== round || open.upTo !== upTo) setOpen({round, upTo});
  return (section: number) => section < upTo;
}
