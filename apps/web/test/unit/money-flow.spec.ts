// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';

import {buildMoneyFlow} from '../../src/features/insights/utils/money-flow';

const part = (key: string, amount: string, label = key) => ({key, label, amount, count: 1});
const nodes = (side: {label: string; cents: number}[]) =>
  side.map(({label, cents}) => [label, cents]);

test('the money flow runs from income sources to the five biggest categories, the rest and what was left over', () => {
  const flow = buildMoneyFlow({
    income: 1_000_000,
    spending: 715_000,
    sources: [
      part('INCOME:example employer', '9600.00', 'Example Employer'),
      part('INCOME:example shop', '300.00', 'Example Shop'),
      part('INCOME:example market', '100.00', 'Example Market'),
    ],
    categories: [
      part('HOUSING_AND_UTILITIES', '4000.00'),
      part('SHOPPING', '300.00'),
      part('GROCERIES', '1500.00'),
      part('HEALTH', '400.00'),
      part('TRAVEL', '50.00'),
      part('TRANSPORTATION', '500.00'),
      part('SERVICES', '400.00'),
    ],
  })!;
  expect(nodes(flow.sources)).toEqual([
    ['Example Employer', 960_000],
    ['Other income', 40_000],
  ]);
  expect(nodes(flow.targets)).toEqual([
    ['Housing and utilities', 400_000],
    ['Groceries', 150_000],
    ['Transportation', 50_000],
    ['Health and fitness', 40_000],
    ['Services', 40_000],
    ['Other (2 categories)', 35_000],
    ['Left over', 285_000],
  ]);
  expect(flow.targets.map((node) => node.share)).toEqual([
    0.4, 0.15, 0.05, 0.04, 0.04, 0.035, 0.285,
  ]);
  expect([flow.income, flow.spending, flow.total]).toEqual([1_000_000, 715_000, 1_000_000]);
});

test('a sixth category keeps its own name rather than an Other of one', () => {
  const keys = [
    'HOUSING_AND_UTILITIES',
    'GROCERIES',
    'SHOPPING',
    'TRAVEL',
    'TRANSPORTATION',
    'HEALTH',
  ];
  const flow = buildMoneyFlow({
    income: 0,
    spending: 60_000,
    sources: [],
    categories: keys.map((key) => part(key, '100.00')),
  })!;
  expect(flow.targets.map((node) => node.key)).toEqual(keys);
});

test('spending more than came in draws the shortfall from the balance', () => {
  const flow = buildMoneyFlow({
    income: 200_000,
    spending: 250_000,
    sources: [part('INCOME:example employer', '2000.00', 'Example Employer')],
    categories: [part('HOUSING_AND_UTILITIES', '2410.00'), part('HEALTH', '90.00')],
  })!;
  expect(nodes(flow.sources)).toEqual([
    ['Example Employer', 200_000],
    ['From your balance', 50_000],
  ]);
  expect(nodes(flow.targets)).toEqual([
    ['Housing and utilities', 241_000],
    ['Health and fitness', 9_000],
  ]);
  expect(flow.targets.map((node) => node.share)).toEqual([0.964, 0.036]);
  expect(flow.total).toBe(250_000);
});

test('with next to no income, shares are of what went out and the tiny source is not drawn', () => {
  const flow = buildMoneyFlow({
    income: 36,
    spending: 60_000,
    sources: [part('INCOME:example bank', '0.36', 'Example Bank')],
    categories: [part('INSURANCE', '168.00'), part('GROCERIES', '432.00')],
  })!;
  expect(nodes(flow.sources)).toEqual([['From your balance', 59_964]]);
  expect(flow.targets.map((node) => node.share)).toEqual([0.72, 0.28]);
  expect(flow.income).toBe(36);
});

test('small sources that share one node are left out only when the node is under 1% too', () => {
  const sources = (each: string) => [
    part('INCOME:example employer', '1000.00', 'Example Employer'),
    part('INCOME:example shop', each, 'Example Shop'),
    part('INCOME:example market', each, 'Example Market'),
  ];
  const labels = (each: string, income: number) =>
    buildMoneyFlow({
      income,
      spending: 0,
      sources: sources(each),
      categories: [],
    })!.sources.map((node) => node.label);
  expect(labels('6.00', 101_200)).toEqual(['Example Employer', 'Other income']);
  expect(labels('4.00', 100_800)).toEqual(['Example Employer']);
});

test('refunds are a source of their own, so both sides come to the same, and no share passes 100%', () => {
  const flow = buildMoneyFlow({
    income: 5_000,
    spending: 10_000,
    sources: [part('INCOME:example employer', '50.00', 'Example Employer')],
    categories: [part('GROCERIES', '150.00'), part('SHOPPING', '-50.00')],
  })!;
  expect(nodes(flow.sources)).toEqual([
    ['Example Employer', 5_000],
    ['Refunds', 5_000],
    ['From your balance', 5_000],
  ]);
  expect(nodes(flow.targets)).toEqual([['Groceries', 15_000]]);
  expect(flow.targets[0].share).toBe(1);
  expect(flow.sources.every((node) => node.share <= 1)).toBe(true);
  expect(flow.total).toBe(15_000);
});

test('a period whose refunds cover all it spent shows both', () => {
  const flow = buildMoneyFlow({
    income: 0,
    spending: 0,
    sources: [],
    categories: [part('SHOPPING', '100.00'), part('TRAVEL', '-100.00')],
  })!;
  expect(nodes(flow.sources)).toEqual([['Refunds', 10_000]]);
  expect(nodes(flow.targets)).toEqual([['Shopping', 10_000]]);
});

test('a period with nothing in or out has no flow', () => {
  expect(buildMoneyFlow({income: 0, spending: 0, sources: [], categories: []})).toBeNull();
});
