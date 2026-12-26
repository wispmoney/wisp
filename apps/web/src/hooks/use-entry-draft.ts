import {useEffect, useRef, useState} from 'react';

import {useCurrentAccountId} from './use-current-account';
import {useShownEntry} from './use-shown-entry';

const drafts = new Map<string, string>();

export function useEntryDraft(applied: string) {
  const accountId = useCurrentAccountId();
  const {__TSR_key: entry} = useShownEntry();
  const key = `${accountId} ${entry}`;
  const [draft, setDraft] = useState(() => drafts.get(key) ?? applied);
  const latest = useRef({key, draft, applied});
  useEffect(() => {
    latest.current = {key, draft, applied};
    if (draft === applied) drafts.delete(key);
  }, [key, draft, applied]);
  useEffect(
    () => () => {
      const left = latest.current;
      if (left.draft !== left.applied) drafts.set(left.key, left.draft);
    },
    [],
  );
  return [draft, setDraft] as const;
}
