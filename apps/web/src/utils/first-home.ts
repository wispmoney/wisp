export type FirstHome = {accountId: string; importIds: readonly string[]};

let kept: FirstHome | null = null;
const watchers = new Set<() => void>();

const keep = (next: FirstHome | null) => {
  kept = next;
  watchers.forEach((changed) => changed());
};

export const firstHome = () => kept;
export const firstHomeOf = (accountId: string | undefined, home = kept) =>
  home?.accountId === accountId ? home : null;
export const watchFirstHome = (changed: () => void) => {
  watchers.add(changed);
  return () => {
    watchers.delete(changed);
  };
};

export const keepFirstHome = (accountId: string, importId?: string) => {
  const before = firstHomeOf(accountId)?.importIds ?? [];
  keep({accountId, importIds: importId ? [...before, importId] : before});
};
export const dropFromFirstHome = (importId: string) => {
  if (kept) keep({...kept, importIds: kept.importIds.filter((id) => id !== importId)});
};
export const forgetFirstHome = () => keep(null);
