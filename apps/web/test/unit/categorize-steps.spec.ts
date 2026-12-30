import type {BankTransaction} from '@wisp/contracts';
import {expect, it} from 'vitest';

import {
  alreadyIn,
  stepsOf as readSteps,
  totalOf,
  withAmountsIn,
} from '@/features/transactions/utils/categorize-steps';
import {
  add,
  answer,
  back,
  doubt,
  file,
  pass,
  paymentsLeft,
  paymentsSkipped,
  settled,
  startWalk,
  whereItWent,
} from '@/features/transactions/utils/categorize-walk';

const payment = (id: string, more: Partial<BankTransaction> = {}) =>
  ({
    id,
    date: '2026-11-01',
    merchantGroupId: null,
    direction: 'EXPENSE',
    amount: '-10.00',
    currency: 'EUR',
    amountInBaseCurrency: '-10.00',
    category: null,
    categoryStatus: 'FAILED',
    categorySuggestions: [],
    categoryWaitingUntil: null,
    ...more,
  }) as BankTransaction;

const stepsOf = (rows: BankTransaction[]) => readSteps(rows, 'EUR');

const idsOf = (rows: BankTransaction[]) =>
  stepsOf(rows).map(({payments}) => payments.map(({id}) => id));

it('puts a merchant’s payments of one direction in one step, and a payment without a merchant in its own', () => {
  expect(
    idsOf([
      payment('shop-1', {merchantGroupId: 'shop'}),
      payment('loose-1'),
      payment('refund', {merchantGroupId: 'shop', direction: 'INCOME', date: '2026-10-01'}),
      payment('loose-2', {date: '2026-10-20'}),
      payment('shop-2', {merchantGroupId: 'shop', date: '2026-11-05'}),
    ]),
  ).toEqual([['shop-2', 'shop-1'], ['loose-1'], ['loose-2'], ['refund']]);
});

it('starts with the merchant that has the most payments, and among equals with the newest', () => {
  expect(
    idsOf([
      payment('new', {date: '2026-11-09'}),
      payment('newest', {date: '2026-11-10'}),
      payment('a', {merchantGroupId: 'a', date: '2026-01-01'}),
      payment('b', {merchantGroupId: 'a', date: '2026-01-02'}),
    ]),
  ).toEqual([['b', 'a'], ['newest'], ['new']]);
});

it('offers the three categories suggested most often for the merchant', () => {
  const [step] = stepsOf([
    payment('1', {merchantGroupId: 'a', categorySuggestions: ['TRAVEL', 'SHOPPING']}),
    payment('2', {merchantGroupId: 'a', categorySuggestions: ['GROCERIES', 'EATING_OUT']}),
    payment('3', {merchantGroupId: 'a', categorySuggestions: ['GROCERIES', 'SHOPPING']}),
    payment('4', {merchantGroupId: 'a', categorySuggestions: ['GROCERIES']}),
  ]);
  expect(step.suggestions).toEqual(['GROCERIES', 'SHOPPING', 'TRAVEL']);
});

const FRANCS = payment('francs', {
  amount: '-5.00',
  currency: 'CHF',
  amountInBaseCurrency: '-5.35',
});

it.each([
  ['one currency in that currency', [FRANCS, FRANCS], '-CHF 10.00'],
  [
    'cents without a rounding error',
    [payment('a', {amount: '-0.10'}), payment('b', {amount: '-0.20'})],
    '-€0.30',
  ],
  ['several currencies in the main one', [payment('a'), FRANCS], '-€15.35'],
  [
    'nothing when a payment has no rate',
    [payment('a'), {...FRANCS, amountInBaseCurrency: null}],
    null,
  ],
])('totals %s', (_, payments, total) => {
  expect(totalOf(payments, 'EUR')?.replace(/\s/g, ' ') ?? null).toBe(total);
});

it('keeps converted amounts to the currency they were read in, and takes the merchant’s newer ones', () => {
  const [step] = stepsOf([payment('own', {merchantGroupId: 'a', amountInBaseCurrency: '-10.00'})]);
  const amounts = (currency: string | null, rows?: BankTransaction[]) =>
    withAmountsIn(currency, step, rows).map(({amountInBaseCurrency}) => amountInBaseCurrency);
  expect(amounts('EUR')).toEqual(['-10.00']);
  expect(amounts('USD')).toEqual([null]);
  expect(amounts('USD', [payment('own', {amountInBaseCurrency: '-11.00'})])).toEqual(['-11.00']);
});

it('lists the merchant’s categorized payments of the same direction, one group per category', () => {
  const [step] = stepsOf([payment('own', {merchantGroupId: 'a'})]);
  const done = (id: string, category: BankTransaction['category'], more = {}) =>
    payment(id, {category, categoryStatus: 'COMPLETED', ...more});
  const groups = alreadyIn(
    [
      payment('own', {merchantGroupId: 'a'}),
      done('one', 'SHOPPING'),
      done('two', 'GROCERIES'),
      done('three', 'GROCERIES', {date: '2026-11-08'}),
      done('back', 'REFUND', {direction: 'INCOME'}),
    ],
    step,
  );
  expect(groups.map(({category, payments}) => [category, payments.map(({id}) => id)])).toEqual([
    ['GROCERIES', ['three', 'two']],
    ['SHOPPING', ['one']],
  ]);
});

const walkOf = () =>
  startWalk(
    stepsOf([
      payment('a1', {merchantGroupId: 'a'}),
      payment('a2', {merchantGroupId: 'a'}),
      payment('b', {date: '2026-10-02'}),
      payment('c', {date: '2026-10-01'}),
    ]),
  );
const at = (walk: ReturnType<typeof walkOf>) => walk.steps[walk.at]?.payments[0].id ?? 'end';

it('counts what is left, and an unticked payment as skipped', () => {
  let walk = walkOf();
  expect(paymentsLeft(walk)).toBe(4);
  walk = answer(walk, 'GROCERIES', ['a1']);
  expect([at(walk), paymentsLeft(walk), paymentsSkipped(walk)]).toEqual(['b', 2, 3]);
  expect(whereItWent(walk, walk.steps[0])).toEqual([
    ['GROCERIES', 1],
    ['left', 1],
  ]);
});

it('counts the saved part of a step as done and only the rest as skipped', () => {
  const walk = pass(file(walkOf(), 'GROCERIES', ['a1']));
  expect([at(walk), paymentsSkipped(walk)]).toEqual(['b', 3]);
  expect(whereItWent(walk, walk.steps[0])).toEqual([
    ['GROCERIES', 1],
    ['left', 1],
  ]);
});

it('never counts a payment whose save was not confirmed as filed or skipped', () => {
  const again = doubt(back(answer(walkOf(), 'GROCERIES', ['a1', 'a2'])), ['a2']);
  expect(whereItWent(again, again.steps[0])).toEqual([
    ['GROCERIES', 1],
    ['unconfirmed', 1],
  ]);
  const first = pass(doubt(walkOf(), ['a1', 'a2']));
  expect(paymentsSkipped(first)).toBe(2);
  expect(whereItWent(first, first.steps[0])).toEqual([['unconfirmed', 2]]);
  expect(whereItWent(file(first, 'SHOPPING', ['a1', 'a2']), first.steps[0])).toEqual([
    ['SHOPPING', 2],
  ]);
});

it('returns a payment whose repeated save was refused to where it was before', () => {
  const again = doubt(back(answer(walkOf(), 'GROCERIES', ['a1'])), ['a1', 'a2']);
  const refused = settled(again, ['a1', 'a2']);
  expect(refused.unconfirmed).toEqual([]);
  expect(whereItWent(refused, refused.steps[0])).toEqual([
    ['GROCERIES', 1],
    ['left', 1],
  ]);
});

it('goes back without changing anything, and on to the end through the steps already decided', () => {
  let walk = pass(answer(walkOf(), 'GROCERIES', ['a1', 'a2']));
  expect(at(walk)).toBe('c');
  walk = back(back(walk));
  expect([at(walk), walk.answers[walk.steps[0].id].category]).toEqual(['a1', 'GROCERIES']);
  walk = answer(walk, 'SHOPPING', ['a1', 'a2']);
  expect(whereItWent(walk, walk.steps[0])).toEqual([['SHOPPING', 2]]);
  walk = pass(walk);
  expect(at(walk)).toBe('c');
  walk = answer(walk, 'TRAVEL', ['c']);
  expect([at(walk), paymentsSkipped(walk)]).toEqual(['end', 1]);
});

it('takes payments that arrived meanwhile as further steps', () => {
  const walk = add(pass(pass(pass(walkOf()))), stepsOf([payment('late')]));
  expect([at(walk), paymentsLeft(walk)]).toEqual(['late', 1]);
});
