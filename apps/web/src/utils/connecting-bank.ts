import {z} from 'zod';

import {readStorage, writeStorage} from './storage';

export type ConnectingBank = {name: string; country: string};
export type Origin = {index: number | null; href: string; firstRun: boolean};
export type Connecting = {bank: ConnectingBank; from: Origin | null};

const CONNECTING_KEY = 'wisp-connecting-bank';

const connectingSchema = z.object({
  accountId: z.string(),
  name: z.string(),
  country: z.string(),
  from: z
    .object({href: z.string().startsWith('/'), firstRun: z.boolean()})
    .nullish()
    .catch(null),
});

export function connectingBank(accountId: string | undefined): Connecting | null {
  try {
    const saved = connectingSchema.parse(JSON.parse(readStorage('session', CONNECTING_KEY) ?? ''));
    if (saved.accountId !== accountId) return null;
    const {name, country, from} = saved;
    return {bank: {name, country}, from: from ? {...from, index: null} : null};
  } catch {
    return null;
  }
}

export const forgetConnectingBank = () => writeStorage('session', CONNECTING_KEY, null);

export function keepConnectingBank(accountId: string, {bank, from}: Connecting) {
  const {name, country} = bank;
  const place = from && {href: from.href, firstRun: from.firstRun};
  writeStorage('session', CONNECTING_KEY, JSON.stringify({accountId, name, country, from: place}));
}

export function takeConnectingBank(accountId: string | undefined) {
  const connecting = connectingBank(accountId);
  return forgetConnectingBank() ? connecting : null;
}
