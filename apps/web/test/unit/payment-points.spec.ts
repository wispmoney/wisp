import type {RecurringSeries} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {drawingOf} from '@/features/upcoming/utils/payment-points';

test('payments take the category colour, and money received keeps its own', () => {
  const drawn = (series: Partial<RecurringSeries>) =>
    drawingOf({currency: 'EUR', typicalAmount: '12.99', ...series} as RecurringSeries).series;
  expect(drawn({direction: 'EXPENSE', category: 'GROCERIES'})).toEqual([
    {label: 'Paid', tone: 'out', colour: 'var(--color-category-groceries)'},
  ]);
  expect(drawn({direction: 'INCOME', category: 'INCOME'})).toEqual([
    {label: 'Received', tone: 'in'},
  ]);
});
