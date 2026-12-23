import type {ErrorEvent} from '@sentry/browser';
import {expect, test} from 'vitest';

import {scrubBreadcrumb, scrubErrorEvent} from '../../src/utils/error-event-scrub';

const ACCOUNT_ID = '0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';

const event: ErrorEvent = {
  type: undefined,
  event_id: 'a'.repeat(32),
  timestamp: 1796233297.672,
  platform: 'javascript',
  level: 'error',
  release: '0123456789abcdef0123456789abcdef01234567',
  environment: 'production',
  sdk: {name: 'sentry.javascript.browser', version: '11.13.0'},
  transaction: `/accounts/${ACCOUNT_ID}`,
  request: {
    url: `https://app.example.test/accounts/${ACCOUNT_ID}?search=Example%20Shop`,
    query_string: 'search=Example%20Shop',
    headers: {
      'User-Agent': 'Example-Browser/1.0',
      Referer: 'https://app.example.test/?ref=example',
    },
    cookies: {session: 'example-session-value'},
    data: {email: 'user@example.com'},
  },
  user: {id: ACCOUNT_ID, email: 'user@example.com', ip_address: '192.0.2.10'},
  tags: {merchant: 'Example Shop'},
  extra: {iban: 'NL91ABNA0417164300'},
  contexts: {culture: {timezone: 'Europe/Amsterdam'}},
  debug_meta: {
    images: [
      {
        type: 'sourcemap',
        code_file: 'https://app.example.test/assets/index-abc.js',
        debug_id: 'b'.repeat(32),
      },
    ],
  },
  exception: {
    values: [
      {
        type: 'TypeError',
        value:
          'Cannot use "in" operator to search for "total" in Example Shop\n at Example Street\n Example Shop https://shop.example.test:443',
        mechanism: {type: 'onerror', handled: false, data: {element: 'Example Shop'}},
        stacktrace: {
          frames: [
            {
              filename: `https://app.example.test/accounts/${ACCOUNT_ID}?search=Example%20Shop`,
              function: 'onclick',
              lineno: 3,
              colno: 9,
            },
            {
              filename: 'https://app.example.test/assets/index-abc.js?v=1#frame',
              abs_path: 'https://app.example.test/assets/index-abc.js?v=1#frame',
              function: 'render',
              lineno: 1,
              colno: 2048,
              in_app: true,
              vars: {email: 'user@example.com'},
              pre_context: ['const shop = "Example Shop";'],
              context_line: 'shop.total.amount',
            },
            {filename: 'Example Street', function: '?', in_app: true},
            {
              filename: 'https://shop.example.test',
              function: 'Example Shop ',
              lineno: 443,
              in_app: true,
            },
          ],
        },
      },
    ],
  },
  breadcrumbs: [
    {
      category: 'navigation',
      timestamp: 1,
      data: {from: '/transactions?search=Example%20Shop', to: `/accounts/${ACCOUNT_ID}`},
    },
    {
      category: 'fetch',
      timestamp: 2,
      data: {url: `/api/bank-transactions?search=Example%20Shop`, method: 'GET'},
    },
    {category: 'ui.click', timestamp: 3, message: 'button[aria-label="Example Shop"]'},
    {category: 'console', timestamp: 4, message: 'user@example.com'},
  ],
};

test("an error event keeps the error's type, code, code location, route templates and release, and nothing else", () => {
  const thrown = Object.assign(new TypeError('Example Shop'), {code: 'example_refused'});
  expect(scrubErrorEvent(event, {originalException: thrown})).toEqual({
    type: undefined,
    event_id: 'a'.repeat(32),
    timestamp: 1796233297.672,
    platform: 'javascript',
    level: 'error',
    release: '0123456789abcdef0123456789abcdef01234567',
    environment: 'production',
    sdk: {name: 'sentry.javascript.browser', version: '11.13.0'},
    transaction: '/accounts/$id',
    fingerprint: undefined,
    debug_meta: event.debug_meta,
    exception: {
      values: [
        {
          type: 'TypeError',
          value: 'example_refused on /accounts/$id',
          mechanism: {
            type: 'onerror',
            handled: false,
            source: undefined,
            exception_id: undefined,
            parent_id: undefined,
          },
          stacktrace: {
            frames: [
              {
                filename: 'https://app.example.test/accounts/$id',
                abs_path: undefined,
                function: 'onclick',
                lineno: 3,
                colno: 9,
                in_app: undefined,
              },
              {
                filename: 'https://app.example.test/assets/index-abc.js',
                abs_path: 'https://app.example.test/assets/index-abc.js',
                function: 'render',
                lineno: 1,
                colno: 2048,
                in_app: true,
              },
            ],
          },
        },
      ],
    },
    breadcrumbs: [
      {category: 'navigation', timestamp: 1, data: {from: '/transactions', to: '/accounts/$id'}},
    ],
  });
});

test("a free-text code is left out, and a cause doesn't take the code of the error it caused", () => {
  const values = (code: string) =>
    scrubErrorEvent(
      {
        type: undefined,
        exception: {
          values: [
            {
              type: 'SyntaxError',
              value: 'Example Shop',
              mechanism: {type: 'chained', parent_id: 0},
            },
            {type: 'Error', value: 'Example Shop', mechanism: {type: 'generic', exception_id: 0}},
          ],
        },
      },
      {originalException: Object.assign(new Error('Example Shop'), {code})},
    ).exception?.values?.map(({value}) => value);

  expect(values('example_refused')).toEqual([undefined, 'example_refused']);
  expect(values('Refused for Example Shop')).toEqual([undefined, undefined]);
});

test('only navigation breadcrumbs are kept, as route templates', () => {
  expect(
    scrubBreadcrumb({
      category: 'navigation',
      timestamp: 5,
      data: {from: '/', to: '/insights/months/2026-11'},
    }),
  ).toEqual({category: 'navigation', timestamp: 5, data: {from: '/', to: '/insights/months/$id'}});
  expect(
    scrubBreadcrumb({category: 'xhr', timestamp: 6, data: {url: '/api/accounts/me'}}),
  ).toBeNull();
});
