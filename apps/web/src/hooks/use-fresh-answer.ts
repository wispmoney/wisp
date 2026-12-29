import {type QueryKey, hashKey, notifyManager, useQueryClient} from '@tanstack/react-query';
import {useEffectEvent, useLayoutEffect, useState, useSyncExternalStore} from 'react';

import {type ReadOfData, useHeldFailure} from './use-held-failure';

type AskedRead<Answer> = Omit<ReadOfData, 'data'> & {data: Answer | undefined};

type Heard = {visit: number; is: 'answered' | 'failed' | 'waiting'};

const HEARD_BY = {success: 'answered', error: 'failed', invalidate: 'waiting'} as const;

function createHeardStore() {
  let heard: Heard = {visit: 0, is: 'waiting'};
  let onChange: (() => void) | null = null;
  return {
    read: () => heard,
    hear: (next: Heard) => {
      heard = next;
      notifyManager.schedule(() => onChange?.());
    },
    subscribe: (listener: () => void) => {
      onChange = listener;
      return () => (onChange = null);
    },
  };
}

// apps/web/docs/frontend-conventions.md, "Query caches": a question states and allows only what a read begun after opening says.
export function useFreshAnswer<Answer>(
  read: AskedRead<Answer>,
  {
    queryKey,
    open,
    sending,
    since = 0,
  }: {queryKey: QueryKey; open: boolean; sending: boolean; since?: number},
) {
  const cache = useQueryClient().getQueryCache();
  const hash = hashKey(queryKey);
  const asked = open ? `${since} ${hash}` : null;
  const [visit, setVisit] = useState<{
    asked: string | null;
    number: number;
    answer: Answer | undefined;
  }>({asked: null, number: 0, answer: undefined});
  if (asked !== visit.asked)
    setVisit(
      asked === null ? {...visit, asked} : {asked, number: visit.number + 1, answer: undefined},
    );
  const [store] = useState(createHeardStore);
  // React: a render reads TanStack Query's stores as they are now, but a state update only later.
  const heard = useSyncExternalStore(store.subscribe, store.read);
  const now = heard.visit === visit.number ? heard.is : 'waiting';
  const fresh = now === 'answered' && !read.isPlaceholderData ? read.data : undefined;
  const isAsking = open && !sending;
  if (isAsking && asked === visit.asked && fresh !== undefined && fresh !== visit.answer)
    setVisit({...visit, answer: fresh});

  const ask = useEffectEvent(() => {
    // TanStack Query: refetch joins a first load that is on its way, whose answer can be older than the question.
    void cache.get(hash)?.cancel({silent: true});
    const stop = cache.subscribe((event) => {
      if (event.type !== 'updated' || event.query.queryHash !== hash) return;
      const {action} = event;
      if (action.type !== 'success' && action.type !== 'error' && action.type !== 'invalidate')
        return;
      if (action.type === 'success' && action.manual) return;
      store.hear({visit: visit.number, is: HEARD_BY[action.type]});
    });
    void read.refetch();
    return stop;
  });
  useLayoutEffect(() => {
    if (open) return ask();
  }, [open, visit.number]);

  const answer = isAsking ? fresh : visit.answer;
  const failure = useHeldFailure(
    {
      ...read,
      data: answer,
      isPlaceholderData: false,
      isError: read.isError && now === 'failed',
    },
    {scope: String(visit.number)},
  );
  return {answer, failure: isAsking ? failure : undefined};
}
