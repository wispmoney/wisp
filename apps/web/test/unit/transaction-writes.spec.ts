import {QueryObserver} from '@tanstack/react-query';
import type {BankTransaction} from '@wisp/contracts';
import {afterEach, expect, test, vi} from 'vitest';

import {bankQueryKeys} from '../../src/features/banking/api/query-keys';
import type {TransactionWrite} from '../../src/features/banking/api/transaction-writes';
import {createHookHarness} from '../utils/hook-harness';

const {client, load} = createHookHarness({});
const {writeTransactions} = load('src/features/banking/api/transaction-writes.ts') as {
  writeTransactions: <Result>(
    queryClient: typeof client,
    write: TransactionWrite<Result>,
  ) => Promise<Result>;
};

const FIRST = 'example-first';
const SECOND = 'example-second';
const transaction = (id: string, note: string) => ({id, note}) as BankTransaction;
const noteOf = (id: string) =>
  client.getQueryData<BankTransaction>(bankQueryKeys.transaction(id))?.note;

function held<Value>() {
  let reply!: (value: Value) => void;
  let refuse!: (error: Error) => void;
  const answer = new Promise<Value>((resolve, reject) => {
    reply = resolve;
    refuse = reject;
  });
  return {answer, reply, refuse};
}

function noteWrite(ids: TransactionWrite<BankTransaction>['ids'], sent: string[], name: string) {
  const server = held<BankTransaction>();
  const saved = writeTransactions(client, {
    kind: 'note',
    ids,
    send: () => {
      sent.push(name);
      return server.answer;
    },
    stored: (updated) => updated,
  });
  return {...server, saved};
}

afterEach(() => client.clear());

for (const {name, first, second} of [
  {name: 'the same transaction', first: [FIRST], second: [FIRST]},
  {name: 'one transaction in common', first: [FIRST, SECOND], second: [SECOND]},
  {name: 'every transaction a bulk edit may reach', first: 'any', second: [FIRST]},
] as const) {
  test(`writes to ${name} are sent in turn, and the last one stays`, async () => {
    const sent: string[] = [];
    const earlier = noteWrite(first, sent, 'earlier');
    const later = noteWrite(second, sent, 'later');
    await expect.poll(() => sent).toEqual(['earlier']);
    earlier.reply(transaction(second[0], 'earlier'));
    await earlier.saved;
    await expect.poll(() => sent).toEqual(['earlier', 'later']);
    later.reply(transaction(second[0], 'later'));
    await later.saved;
    expect(noteOf(second[0])).toBe('later');
  });
}

test('writes to different transactions are sent at once', async () => {
  const sent: string[] = [];
  const one = noteWrite([FIRST], sent, 'one');
  const other = noteWrite([SECOND], sent, 'other');
  await expect.poll(() => sent).toEqual(['one', 'other']);
  one.reply(transaction(FIRST, 'one'));
  other.reply(transaction(SECOND, 'other'));
  await Promise.all([one.saved, other.saved]);
});

test('a refused write changes nothing and lets the next one through', async () => {
  const sent: string[] = [];
  client.setQueryData(bankQueryKeys.transaction(FIRST), transaction(FIRST, 'before'));
  const refused = noteWrite([FIRST], sent, 'refused');
  const next = noteWrite([FIRST], sent, 'next');
  refused.refuse(new Error('Synthetic refusal'));
  await expect(refused.saved).rejects.toThrow('Synthetic refusal');
  expect(noteOf(FIRST)).toBe('before');
  await expect.poll(() => sent).toEqual(['refused', 'next']);
  next.reply(transaction(FIRST, 'next'));
  await next.saved;
  expect(noteOf(FIRST)).toBe('next');
});

test('a read that began before a write was stored is read again instead of shown', async () => {
  const stale = held<BankTransaction>();
  const read = vi
    .fn<() => Promise<BankTransaction>>()
    .mockReturnValueOnce(stale.answer)
    .mockResolvedValue(transaction(SECOND, 'after'));
  const unsubscribe = new QueryObserver(client, {
    queryKey: bankQueryKeys.transaction(SECOND),
    queryFn: read,
  }).subscribe(() => {});
  const write = noteWrite([FIRST, SECOND], [], 'write');
  write.reply(transaction(FIRST, 'after'));
  await write.saved;
  stale.reply(transaction(SECOND, 'before'));
  await expect.poll(() => noteOf(SECOND)).toBe('after');
  unsubscribe();
});
