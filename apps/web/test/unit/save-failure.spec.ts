import {expect, it} from 'vitest';

import {HttpError, NetworkError} from '@/utils/request-errors';
import {saveFailureText, whenToTryAgain} from '@/utils/save-failure';

const OWN = "Couldn't save the name. Try again.";

it.each([
  ['a refusal without a cause of its own', new HttpError(500, 'Internal Server Error'), OWN],
  ['too many requests', new HttpError(429, '', 45), 'Too many requests. Try again in 45 seconds.'],
  [
    'too many requests for an unknown time',
    new HttpError(429, ''),
    'Too many requests. Try again in a moment.',
  ],
  ['a change that was never sent', new NetworkError(), "Can't reach Wisp. Try again in a moment."],
  [
    'a change that got no answer',
    new NetworkError(false, true),
    "Couldn't confirm it. Check it before you try again.",
  ],
])('%s has one short text', (_, error, text) => {
  expect(saveFailureText(error, OWN)).toBe(text);
});

it('a change without an answer may be sent again where a second one does no harm', () => {
  const lost = new NetworkError(false, true);
  expect(saveFailureText(lost, OWN, {canSendAgain: true})).toBe(
    "Couldn't confirm it. You can send it again.",
  );
});

it.each([
  ['a refusal', new HttpError(500, 'Internal Server Error'), 'Try again.'],
  ['too many requests', new HttpError(429, '', 45), 'Try again in 45 seconds.'],
])('%s says when to try again', (_, error, text) => {
  expect(whenToTryAgain(error)).toBe(text);
});
