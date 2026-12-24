import {expect, it} from 'vitest';

import {HttpError, NetworkError} from '@/utils/api';
import {saveFailureText, saveFailureTexts} from '@/utils/save-failure';

const OWN = "Couldn't save the name. Try again.";

it.each([
  ['a refusal without a cause of its own', new HttpError(500, 'Internal Server Error'), OWN],
  ['too many requests', new HttpError(429, '', 45), 'Too many requests. Wait 45 seconds.'],
  [
    'too many requests for an unknown time',
    new HttpError(429, ''),
    'Too many requests. Try again later.',
  ],
  ['a change that was never sent', new NetworkError(), "Can't reach Wisp. Try again later."],
  [
    'a change that got no answer',
    new NetworkError(false, true),
    "Couldn't confirm it. Check if it saved.",
  ],
])('%s has one short text', (_, error, text) => {
  expect(saveFailureText(error, OWN)).toBe(text);
});

it('holds room for every text, and the longest wait', () => {
  const longest = Math.max(...saveFailureTexts(OWN).map((text) => text.length));
  for (const seconds of [null, 1, 59, 60, 3540, 3600, 86400])
    expect(
      saveFailureText(new HttpError(429, '', seconds ?? undefined), OWN).length,
    ).toBeLessThanOrEqual(longest);
});
