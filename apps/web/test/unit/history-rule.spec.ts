import {expect, test} from 'vitest';

import {reportsOf} from './app-lint-config';

const reports = (code: string, filename = 'src/features/example/components/example.tsx') =>
  reportsOf('no-restricted-globals', code, filename) +
  reportsOf('no-restricted-syntax', code, filename);

test.each(['window.history.back();', 'globalThis.history.go(-2);', 'history.back();'])(
  'the app lint reports %s',
  (code) => expect(reports(code)).toBe(1),
);

test.each(['router.history.back();', 'const {history} = useRouter(); history.go(-1);'])(
  "the app lint allows a step back through the router's history: %s",
  (code) => expect(reports(code)).toBe(0),
);

test("the catalogue's samples may use the browser's history", () => {
  expect(reports('history.go(-1);', 'src/catalogue/interactive.tsx')).toBe(0);
});
