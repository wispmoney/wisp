import type {Tag} from '@wisp/contracts';
import {useSyncExternalStore} from 'react';

type TagId = Tag['id'];

const mergedInto = new Map<TagId, TagId>();
const listeners = new Set<() => void>();
let listed: readonly TagId[] = [];
let gone: ReadonlyMap<TagId, TagId | null> = new Map();

export const noteMerge = (id: TagId, into: TagId) => void mergedInto.set(id, into);

export function noteTags(tags: readonly Pick<Tag, 'id'>[]) {
  const now = new Set(tags.map(({id}) => id));
  const left = listed.filter((id) => !now.has(id));
  const isKnown = [...gone.keys()].every((id) => !now.has(id));
  listed = [...now];
  if (left.length === 0 && isKnown) return;
  gone = new Map([
    ...[...gone].filter(([id]) => !now.has(id)),
    ...left.map((id) => [id, mergedInto.get(id) ?? null] as const),
  ]);
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function withoutGone(ids: readonly TagId[], gone: ReadonlyMap<TagId, TagId | null>) {
  const current = (id: TagId | null, seen: readonly TagId[] = []): TagId | null => {
    if (id === null || !gone.has(id)) return id;
    return seen.includes(id) ? null : current(gone.get(id)!, [...seen, id]);
  };
  return [...new Set(ids.map((id) => current(id)))].filter((id) => id !== null);
}

export function currentTagIds(ids: TagId[] | undefined) {
  if (!ids?.some((id) => gone.has(id))) return ids;
  const current = withoutGone(ids, gone);
  return current.length > 0 ? current : undefined;
}

export function useCurrentTagIds(ids: TagId[] | undefined) {
  useSyncExternalStore(subscribe, () => gone);
  return currentTagIds(ids);
}
