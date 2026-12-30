import type {Tag} from '@wisp/contracts';
import {useSyncExternalStore} from 'react';
import {z} from 'zod';

import {PAGE_LOADED_AT} from '@/utils/saved-data';
import {readStorage, writeStorage} from '@/utils/storage';

type TagId = Tag['id'];

const MERGED_KEY = 'merged-tags';
const mergedSchema = z.record(z.string(), z.string());

function savedMerges(): Record<TagId, TagId> {
  try {
    return mergedSchema.parse(JSON.parse(readStorage('session', MERGED_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

let mergedInto = savedMerges();
let listed: ReadonlySet<TagId> | null = null;
let lastWriteAt = PAGE_LOADED_AT;
const listeners = new Set<() => void>();

function keepMerges(merges: Record<TagId, TagId>) {
  mergedInto = merges;
  writeStorage('session', MERGED_KEY, JSON.stringify(merges));
}

export function noteMerge(id: TagId, into: TagId) {
  lastWriteAt = Date.now();
  keepMerges({...mergedInto, [id]: into});
}

function list(ids: ReadonlySet<TagId>) {
  if (listed?.size === ids.size && [...ids].every((id) => listed!.has(id))) return;
  listed = ids;
  for (const listener of listeners) listener();
}

export function noteNewTag({id}: Pick<Tag, 'id'>) {
  lastWriteAt = Date.now();
  if (listed) list(new Set([...listed, id]));
}

export function noteTags(tags: readonly Pick<Tag, 'id'>[], readAt: number) {
  if (readAt < lastWriteAt) return;
  const ids = new Set(tags.map(({id}) => id));
  const merges = Object.entries(mergedInto);
  const happened = merges.filter(([id]) => !ids.has(id));
  if (happened.length < merges.length) keepMerges(Object.fromEntries(happened));
  list(ids);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function current(id: TagId, seen: readonly TagId[] = []): TagId | null {
  if (!listed || listed.has(id)) return id;
  const into = mergedInto[id];
  return into === undefined || seen.includes(id) ? null : current(into, [...seen, id]);
}

export function currentTagIds(ids: TagId[] | undefined) {
  if (!ids || !listed || ids.every((id) => listed!.has(id))) return ids;
  const kept = [...new Set(ids.map((id) => current(id)))].filter((id) => id !== null);
  return kept.length > 0 ? kept : undefined;
}

export function useCurrentTagIds(ids: TagId[] | undefined) {
  useSyncExternalStore(subscribe, () => listed);
  return currentTagIds(ids);
}
