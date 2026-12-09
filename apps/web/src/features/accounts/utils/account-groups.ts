import {type BankAccount, type BankConnection, bankNameKey} from '@wisp/contracts';

import {isFileConnection} from '@/features/banking/utils/bank-sync-status';

import {connectionProblem} from './account-freshness';

export type AccountEntry = {account: BankAccount; connection: BankConnection};
export type Money = {amount: number; currency: string};

/** One bank's heading on Accounts and the accounts under it. */
export type BankGroup = {
  key: string;
  /** The bank's name as shown; null for the accounts whose statements named no bank (Unknown bank). */
  name: string | null;
  /** The synced connection the heading speaks for; null when every account under it is imported. */
  connection: BankConnection | null;
  accounts: AccountEntry[];
  /** The shown accounts' balances added up when they share one currency; null otherwise. */
  total: Money | null;
};

/**
 * The owner's accounts by bank. Each synced connection is a bank, in the API's order, and the imported accounts of a
 * bank it holds sit under it; other imported accounts group by their bank's name, then those that name none. Banks
 * whose connection is in trouble come first, and stay with no account shown, so their Reconnect stays in reach. Hidden
 * accounts are in no group or total unless `showHidden`; they are listed in `hidden` either way.
 */
export function groupAccounts(
  connections: BankConnection[],
  now: number,
  bankSync: boolean,
  {showHidden = false}: {showHidden?: boolean} = {},
) {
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
    if (entry.account.isHidden && !showHidden) continue;
    const group = isFileConnection(entry.connection)
      ? importedGroup(banks, unknown, entry.account)
      : banks.find(({key}) => key === entry.connection.id)!;
    group.accounts.push(entry);
  }
  const troubled = (group: BankGroup) =>
    !!group.connection && !!connectionProblem(group.connection, now, bankSync);
  const groups = [...banks, unknown]
    .filter((group) => group.accounts.length > 0 || troubled(group))
    .sort((a, b) => Number(troubled(b)) - Number(troubled(a)))
    .map((group) => ({...group, total: oneCurrencyTotal(group.accounts)}));
  const shown = all.filter(({account}) => !account.isHidden);
  return {
    groups,
    total: totalOf(shown),
    hidden: all.filter(({account}) => account.isHidden),
  };
}

/** Whether an imported account sits under a bank the owner also syncs. */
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

/** The account's balance: the current one, else the bank's primary (or first) reported balance. */
export function accountBalance(account: BankAccount): Money | null {
  const current = account.currentBalanceAmount?.trim();
  if (current && Number.isFinite(Number(current)))
    return {amount: Number(current), currency: account.currency};
  const balances = account.latestBalances ?? [];
  const primary = balances.find((balance) => balance.isPrimary) ?? balances[0];
  if (!primary) return null;
  return {amount: Number(primary.amount), currency: primary.currency};
}

const cents = (value: number) => Math.round(value * 100);

/** A bank's subtotal: its shown accounts' known balances when they share one currency. */
function oneCurrencyTotal(entries: AccountEntry[]): Money | null {
  const balances = entries
    .filter(({account}) => !account.isHidden)
    .flatMap(({account}) => accountBalance(account) ?? []);
  if (balances.length === 0) return null;
  const [{currency}] = balances;
  if (balances.some((balance) => balance.currency !== currency)) return null;
  return {amount: balances.reduce((sum, {amount}) => sum + cents(amount), 0) / 100, currency};
}

/**
 * The sum of the known balances: in their currency when they share one, otherwise in the reporting currency. Null
 * when none is known, or when mixed currencies lack the reporting currency or a conversion. Zero balances need no
 * conversion.
 */
function totalOf(entries: AccountEntry[]): Money | null {
  const known = entries.flatMap(({account, connection}) => {
    const balance = accountBalance(account);
    return balance ? [{...balance, account, base: connection.baseCurrency}] : [];
  });
  if (known.length === 0) return null;
  // A zero adds nothing, so it neither needs a conversion nor decides the total's currency.
  const counted = known.filter(({amount}) => amount !== 0);
  if (counted.length === 0) return {amount: 0, currency: known[0].currency};
  const [{currency: first, base}] = counted;
  if (counted.every(({currency}) => currency === first))
    return {
      amount: counted.reduce((sum, {amount}) => sum + cents(amount), 0) / 100,
      currency: first,
    };
  if (!base) return null;
  let sum = 0;
  for (const balance of counted) {
    if (balance.currency === base) sum += cents(balance.amount);
    else if (balance.account.currentBalanceInBaseCurrency)
      sum += cents(Number(balance.account.currentBalanceInBaseCurrency));
    else return null;
  }
  return {amount: sum / 100, currency: base};
}
