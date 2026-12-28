import {readStorage, writeStorage} from '@/utils/storage';

const closedKey = (accountId: string) => `wisp-currency-note-closed:${accountId}`;

export const closedCurrencyNote = (accountId: string) => readStorage('local', closedKey(accountId));

export const closeCurrencyNote = (accountId: string, currency: string) =>
  writeStorage('local', closedKey(accountId), currency);
