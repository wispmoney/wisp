import {beforeEach, expect, test, vi} from 'vitest';

import {
  rememberPaymentDays,
  rememberedPaymentDays,
} from '../../src/features/upcoming/utils/payment-days';

beforeEach(() => {
  const saved = new Map<string, string>();
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', {localStorage: storage});
  return () => vi.unstubAllGlobals();
});

const DAYS = {
  late: ['2026-09-28', '2026-10-13'],
  due: ['2026-09-28', '2026-10-13', '2026-10-15', '2026-11-13', '2026-11-28'],
};

test('the payment days of the last visit are known at the next one, also those that came into the 30 days since', () => {
  expect(rememberedPaymentDays('2026-10-15')).toBeUndefined();
  rememberPaymentDays(DAYS, '2026-10-15');
  expect(rememberedPaymentDays('2026-10-15')).toEqual(DAYS);
  expect(rememberedPaymentDays('2026-10-30')).toEqual(DAYS);
});

test('a visit too old to know the whole 30 days, or one after today, says nothing', () => {
  rememberPaymentDays(DAYS, '2026-10-15');
  expect(rememberedPaymentDays('2026-11-05')).toBeUndefined();
  expect(rememberedPaymentDays('2026-10-14')).toBeUndefined();
});

test('a visit without any payment day is known too', () => {
  rememberPaymentDays({late: [], due: []}, '2026-10-15');
  expect(rememberedPaymentDays('2026-10-16')).toEqual({late: [], due: []});
});
