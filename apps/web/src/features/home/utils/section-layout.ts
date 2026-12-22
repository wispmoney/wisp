import {useState} from 'react';
import {z} from 'zod';

import {useCurrentAccountId} from '@/hooks/use-current-account';
import {readStorage, writeStorage} from '@/utils/storage';

export const HOME_SECTIONS = {
  needs: 'Needs you',
  standsOut: 'Stands out this month',
  coming: 'Coming up',
  latest: 'Latest transactions',
} as const;

export type HomeSectionKey = keyof typeof HOME_SECTIONS;

const KEYS = Object.keys(HOME_SECTIONS) as HomeSectionKey[];

const stored = z.object({
  order: z.array(z.enum(KEYS as [HomeSectionKey, ...HomeSectionKey[]])),
  hidden: z.array(z.enum(KEYS as [HomeSectionKey, ...HomeSectionKey[]])),
});

export type SectionLayout = z.infer<typeof stored>;

const DEFAULT: SectionLayout = {order: KEYS, hidden: []};

const storageKey = (accountId: string | undefined) => `wisp-home-sections:${accountId ?? ''}`;

function read(accountId: string | undefined): SectionLayout {
  try {
    const parsed = stored.safeParse(JSON.parse(readStorage('local', storageKey(accountId)) ?? ''));
    if (!parsed.success) return DEFAULT;
    const order = [...new Set(parsed.data.order)];
    return {
      order: [...order, ...KEYS.filter((key) => !order.includes(key))],
      hidden: parsed.data.hidden,
    };
  } catch {
    return DEFAULT;
  }
}

export function moved(layout: SectionLayout, key: HomeSectionKey, by: -1 | 1): SectionLayout {
  const order = [...layout.order];
  const from = order.indexOf(key);
  const to = from + by;
  if (to < 0 || to >= order.length) return layout;
  [order[from], order[to]] = [order[to], order[from]];
  return {...layout, order};
}

export function shown(layout: SectionLayout, key: HomeSectionKey, show: boolean): SectionLayout {
  const hidden = layout.hidden.filter((entry) => entry !== key);
  return {...layout, hidden: show ? hidden : [...hidden, key]};
}

export function useSectionLayout() {
  const accountId = useCurrentAccountId();
  const [saved, setSaved] = useState(() => ({accountId, layout: read(accountId)}));
  const layout = saved.accountId === accountId ? saved.layout : read(accountId);
  const change = (next: SectionLayout) => {
    setSaved({accountId, layout: next});
    writeStorage('local', storageKey(accountId), JSON.stringify(next));
  };
  return [layout, change] as const;
}
