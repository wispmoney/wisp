import {type BankAccount, type BankConnection, bankNameKey} from '@wisp/contracts';

import {toCents} from '@/utils/money';

import {connectionProblems} from './account-freshness';
import {isFileConnection} from './bank-sync-status';

export type AccountEntry = {account: BankAccount; connection: BankConnection};
export type Money = {amount: number; currency: string};

export type BankGroup = {
  key: string;
  name: string | null;
  connection: BankConnection | null;
  accounts: AccountEntry[];
  total: Money | null;
};

export function groupAccounts(connections: BankConnection[], now: number, bankSync: boolean) {
  const all = connections.flatMap((connection) =>
    connection.bankAccounts.map((account) => ({account, connection})),
  );
  const banks: BankGroup[] = [];
  const unknown: BankGroup = {
    key: 'unknown',
    name: null,
    connection: null,
    accounts: [],
    total: null,
  };
  for (const connection of connections) {
    if (!isFileConnection(connection))
      banks.push({
        key: connection.id,
        name: connection.aspspName,
        connection,
        accounts: [],
        total: null,
      });
  }
  const syncedFirst = [...all].sort(
    (a, b) => Number(isFileConnection(a.connection)) - Number(isFileConnection(b.connection)),
  );
  for (const entry of syncedFirst) {
    if (entry.account.isHidden) continue;
    const group = isFileConnection(entry.connection)
      ? importedGroup(banks, unknown, entry.account)
      : banks.find(({key}) => key === entry.connection.id)!;
    group.accounts.push(entry);
  }
  const troubled = (group: BankGroup) =>
    !!group.connection && connectionProblems(group.connection, now, bankSync).length > 0;
  const groups = [...banks, unknown]
    .filter((group) => group.accounts.length > 0 || troubled(group))
    .sort((a, b) => Number(troubled(b)) - Number(troubled(a)))
    .map((group) => ({...group, total: oneCurrencyTotal(group.accounts)}));
  const shown = all.filter(({account}) => !account.isHidden);
  return {
    groups,
    total: accountsTotal(shown),
    hidden: all.filter(({account}) => account.isHidden),
  };
}

export function importedBesideSync(account: BankAccount, connections: BankConnection[]) {
  if (!account.bankName?.trim()) return false;
  const key = bankNameKey(account.bankName);
  return connections.some(
    (connection) => !isFileConnection(connection) && bankNameKey(connection.aspspName) === key,
  );
}

function importedGroup(banks: BankGroup[], unknown: BankGroup, account: BankAccount) {
  if (!account.bankName?.trim()) return unknown;
  const key = bankNameKey(account.bankName);
  const synced = banks.find(
    (group) => group.connection && bankNameKey(group.connection.aspspName) === key,
  );
  if (synced) return synced;
  const named = banks.find((group) => group.key === `name:${key}`);
  if (named) return named;
  const group: BankGroup = {
    key: `name:${key}`,
    name: account.bankName,
    connection: null,
    accounts: [],
    total: null,
  };
  banks.push(group);
  return group;
}

export function accountBalance(account: BankAccount): Money | null {
  const current = account.currentBalanceAmount?.trim();
  if (current && Number.isFinite(Number(current)))
    return {amount: Number(current), currency: account.currency};
  const balances = account.latestBalances ?? [];
  const primary = balances.find((balance) => balance.isPrimary) ?? balances[0];
  if (!primary) return null;
  return {amount: Number(primary.amount), currency: primary.currency};
}

function oneCurrencyTotal(entries: AccountEntry[]): Money | null {
  const balances = entries.flatMap(({account}) => accountBalance(account) ?? []);
  const [first] = balances;
  if (!first) return null;
  const {currency} = first;
  if (balances.some((balance) => balance.currency !== currency)) return null;
  return {amount: balances.reduce((sum, {amount}) => sum + toCents(amount), 0) / 100, currency};
}

function centsIn(currency: string, account: BankAccount) {
  const balance = accountBalance(account);
  if (!balance) return null;
  if (balance.amount === 0) return 0;
  if (balance.currency === currency) return toCents(balance.amount);
  const converted = account.currentBalanceInBaseCurrency;
  return converted ? toCents(converted) : null;
}

export function centsInTotal(entries: AccountEntry[]) {
  const balances = entries.map(({account}) => accountBalance(account));
  const known = balances.filter((balance) => balance !== null);
  const [first] = known;
  if (!first) return null;
  const moneyIn = [...new Set(known.flatMap(({amount, currency}) => (amount ? currency : [])))];
  const main = entries.find((_, index) => balances[index]?.amount)?.connection.baseCurrency;
  const currency = moneyIn.length > 1 ? main : (moneyIn[0] ?? first.currency);
  if (!currency) return null;
  return {
    currency,
    balances: entries.map((entry) => ({entry, cents: centsIn(currency, entry.account)})),
  };
}

export function accountsTotal(entries: AccountEntry[]): Money | null {
  const counted = centsInTotal(entries.filter(({account}) => accountBalance(account)));
  if (!counted) return null;
  let sum = 0;
  for (const {cents} of counted.balances) {
    if (cents === null) return null;
    sum += cents;
  }
  return {amount: sum / 100, currency: counted.currency};
}
