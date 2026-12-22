import {afterEach, beforeEach, describe, expect, test} from 'vitest';

import {anySignal} from '../../src/utils/any-signal';

for (const browser of ['with AbortSignal.any', 'without AbortSignal.any']) {
  describe(browser, () => {
    if (browser === 'without AbortSignal.any') {
      const native = Object.getOwnPropertyDescriptor(AbortSignal, 'any')!;
      beforeEach(() => {
        delete (AbortSignal as {any?: unknown}).any;
      });
      afterEach(() => {
        Object.defineProperty(AbortSignal, 'any', native);
      });
    }

    test('aborts once any of its signals aborts, with that reason', () => {
      const first = new AbortController();
      const second = new AbortController();
      const signal = anySignal([first.signal, second.signal]);
      expect(signal.aborted).toBe(false);
      second.abort('session ended');
      expect(signal.aborted).toBe(true);
      expect(signal.reason).toBe('session ended');
      first.abort('later');
      expect(signal.reason).toBe('session ended');
    });

    test('starts aborted when one of its signals already is', () => {
      const done = new AbortController();
      done.abort('already');
      const signal = anySignal([new AbortController().signal, done.signal]);
      expect(signal.aborted).toBe(true);
      expect(signal.reason).toBe('already');
    });
  });
}
