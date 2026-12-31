import {beforeEach, expect, test, vi} from 'vitest';

import {describeFailure} from '../../src/components/shared/load-failure';
import {HttpError, NetworkError} from '../../src/utils/request-errors';

beforeEach(() => vi.stubGlobal('navigator', {onLine: true}));

test('a failed load says its cause only when the cause is known', () => {
  const cause = (error: unknown) => describeFailure(error).description;

  expect(cause(new HttpError(404, 'Not found'))).toBeUndefined();
  expect(cause(new Error('Unexpected answer'))).toBeUndefined();
  expect(cause(new HttpError(500, 'Error'))).toBe('Something went wrong on our side.');
  expect(cause(new HttpError(429, 'Slow down'))).toMatch(/^Too many requests\./);
  expect(cause(new NetworkError())).toBe("Can't reach Wisp right now.");
});
