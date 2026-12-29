import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {HttpError, NetworkError, SessionChangedError, changeSession} from '@/utils/api';
import {sendOrFind} from '@/utils/unconfirmed-write';

const lost = new NetworkError(true, true);
const loseAnswer = () => Promise.reject(lost);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

async function outcomeOf(write: Promise<unknown>) {
  const settled = Promise.allSettled([write]);
  await vi.runAllTimersAsync();
  const [outcome] = await settled;
  return outcome;
}

test.each([
  ['at the first look', ['saved']],
  ['at the second look', [undefined, 'saved']],
])('a write whose answer got lost is saved once it is found %s', async (_, looks) => {
  const find = () => Promise.resolve(looks.shift());
  expect(await outcomeOf(sendOrFind(loseAnswer, find))).toEqual({
    status: 'fulfilled',
    value: 'saved',
  });
  expect(looks).toEqual([]);
});

test.each([
  ['is not found', () => Promise.resolve(undefined)],
  ['cannot be looked for', () => Promise.reject(new HttpError(429, ''))],
])('a write whose answer got lost and that %s is unconfirmed', async (_, find) => {
  expect(await outcomeOf(sendOrFind(loseAnswer, find))).toEqual({status: 'rejected', reason: lost});
});

test.each([
  [500, 'failed', HttpError, 1],
  [502, 'unconfirmed', NetworkError, 2],
])('a write answered with %i and not found is %s', async (status, _, reason, looks) => {
  const find = vi.fn(() => Promise.resolve(undefined));
  const write = sendOrFind(() => Promise.reject(new HttpError(status, '')), find);
  const ended = expect(write).rejects.toMatchObject({constructor: reason});
  await vi.runAllTimersAsync();
  await ended;
  expect(find).toHaveBeenCalledTimes(looks);
});

test('a write the server refused fails with its reason, without a look', async () => {
  const refused = new HttpError(404, 'Not found.');
  const find = () => Promise.resolve('saved');
  expect(await outcomeOf(sendOrFind(() => Promise.reject(refused), find))).toEqual({
    status: 'rejected',
    reason: refused,
  });
});

test.each([
  ['before the first look', 0],
  ['during the first look', 1],
  ['between the looks', 2],
  ['during the second look', 3],
])('a write whose session ends %s has no outcome', async (_, moment) => {
  const changeAt = (now: number) => {
    if (now === moment) changeSession();
  };
  let looks = 0;
  const send = () => {
    changeAt(0);
    return loseAnswer();
  };
  const find = () => {
    looks += 1;
    changeAt(looks * 2 - 1);
    if (looks === 1) setTimeout(() => changeAt(2), 100);
    return Promise.resolve(looks > 1 || moment === 1 ? 'of another account' : undefined);
  };
  const write = sendOrFind(send, find);
  const ended = expect(write).rejects.toBeInstanceOf(SessionChangedError);
  await vi.runAllTimersAsync();
  await ended;
});
