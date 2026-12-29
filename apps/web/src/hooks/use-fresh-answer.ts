import {type QueryKey, useQueryClient} from '@tanstack/react-query';
import {useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore} from 'react';

import {type ReadOfData, useHeldFailure} from './use-held-failure';

type AskedRead<Answer> = Omit<ReadOfData, 'data' | 'refetch'> & {
  data: Answer | undefined;
  refetch: (options?: {cancelRefetch?: boolean}) => unknown;
};

function useQueryState(queryKey: QueryKey) {
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback((onChange: () => void) => cache.subscribe(onChange), [cache]);
  return useSyncExternalStore(subscribe, () => cache.find({queryKey, exact: true})?.state);
}

// apps/web/docs/frontend-conventions.md, "Query caches": a question states and allows only what a read since it opened says.
export function useFreshAnswer<Answer>(
  read: AskedRead<Answer>,
  {queryKey, open, sending}: {queryKey: QueryKey; open: boolean; sending: boolean},
) {
  const state = useQueryState(queryKey);
  const answers = state?.dataUpdateCount ?? 0;
  const failures = state?.errorUpdateCount ?? 0;
  const [visit, setVisit] = useState<{
    open: boolean;
    number: number;
    answers: number;
    failures: number;
    answer: Answer | undefined;
  }>({open: false, number: 0, answers, failures, answer: undefined});
  if (open !== visit.open)
    setVisit(
      open
        ? {open, number: visit.number + 1, answers, failures, answer: undefined}
        : {...visit, open},
    );
  const isFresh =
    answers !== visit.answers && state?.isInvalidated === false && !read.isPlaceholderData;
  const fresh = isFresh ? read.data : undefined;
  const isAsking = open && !sending;
  if (isAsking && open === visit.open && fresh !== undefined && fresh !== visit.answer)
    setVisit({...visit, answer: fresh});

  const ask = useEffectEvent(() => void read.refetch({cancelRefetch: false}));
  useEffect(() => {
    if (open) ask();
  }, [open]);

  const answer = isAsking ? fresh : visit.answer;
  const failure = useHeldFailure(
    {
      ...read,
      data: answer,
      isPlaceholderData: false,
      isError: read.isError && failures !== visit.failures,
    },
    {scope: String(visit.number)},
  );
  return {answer, failure: isAsking ? failure : undefined};
}
