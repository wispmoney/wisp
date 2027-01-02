import {expect, test} from 'vitest';

import {endLabelBox} from '../../src/components/charts/end-label';

type Line = (x: number) => number;

const LABEL = {width: 100, height: 12};
const over = (line: Line) => (from: number, to: number) => [line(from), line(Math.min(to, 300))];

const placed = (
  compared: Line,
  {
    label = LABEL,
    ticks = [0, 100],
    others = [],
    marker = [],
  }: {
    label?: typeof LABEL;
    ticks?: number[];
    others?: Line[];
    marker?: {left: number; right: number; top: number; bottom: number}[];
  } = {},
) =>
  endLabelBox({
    plot: {width: 300},
    label,
    end: compared(300),
    ticks,
    comparedOver: over(compared),
    othersOver: (from, to) => others.map((line) => over(line)(from, to)),
    marker,
  });

test('the amount stands at the line’s end, right above it, or right below where a grid line runs between them', () => {
  expect(placed(() => 60)).toEqual({left: 200, right: 300, top: 44, bottom: 56});
  for (const grid of [59, 50, 42])
    expect(placed(() => 60, {ticks: [0, grid, 100]})).toMatchObject({left: 200, top: 64});
  const steady = (x: number) => 180 - x / 2;
  expect(placed(steady)).toMatchObject({left: 200, bottom: 26});
  expect(placed(steady, {ticks: [0, 150], others: [(x) => steady(x) - 10]})).toBeUndefined();
});

test('where the end has no clear place the amount moves left along the line, at the same distance, and is left out before a grid line or a far place parts them', () => {
  const inTheWay = {left: 260, right: 300, top: 20, bottom: 90};
  const beside = placed(() => 60, {marker: [inTheWay]});
  expect(beside).toMatchObject({top: 44, bottom: 56});
  expect(beside!.right).toBeLessThanOrEqual(256);
  expect(beside!.right).toBeGreaterThan(248);

  expect(placed(() => 60, {ticks: [0, 50, 70, 100]})).toBeUndefined();
  expect(placed(() => 60, {others: [() => 50, () => 70]})).toBeUndefined();
  const risesAtTheEnd = (x: number) => (x < 250 ? 62 : 50);
  const atTheEnd = {left: 240, right: 300, top: 20, bottom: 90};
  expect(placed(risesAtTheEnd, {marker: [atTheEnd]})).toMatchObject({top: 46});
  expect(placed(risesAtTheEnd, {marker: [atTheEnd], ticks: [0, 55, 100]})).toBeUndefined();
  expect(
    placed(() => 60, {marker: [{left: 190, right: 300, top: 0, bottom: 100}]}),
  ).toBeUndefined();
});

test('the amount never stands below the bottom grid line, where the dates are', () => {
  const nothingUsual = () => 174;
  const ticks = [0, 58, 116, 174];
  const label = {width: 100, height: 17};
  expect(placed(nothingUsual, {label, ticks})).toMatchObject({top: 153, bottom: 170});
  expect(placed(nothingUsual, {label, ticks, others: [() => 160]})).toBeUndefined();
});
