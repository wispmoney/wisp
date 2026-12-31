import {expect, it} from 'vitest';

import {reportsOf} from './app-lint-config';

const FILE = 'src/features/trends/components/example.tsx';
const reports = (code: string) =>
  reportsOf('react-x/no-missing-key', code, FILE) + reportsOf('no-restricted-syntax', code, FILE);

it.each([
  ['a list item', (key: string) => `rows.map((row) => <Row ${key} name={row.name} />)`],
  ['a list item that spreads props', (key: string) => `rows.map((row) => <Row ${key} {...row} />)`],
  [
    'a list item that spreads props, returned from a block',
    (key: string) => `rows.map((row) => { const props = row; return <Row ${key} {...props} />; })`,
  ],
  [
    'a list item that spreads props, returned early',
    (key: string) => `rows.map((row) => { if (row.shown) return <Row ${key} {...row} />; })`,
  ],
  [
    'a list item that spreads props, returned early from a block',
    (key: string) => `rows.map((row) => { if (row.shown) { return <Row ${key} {...row} />; } })`,
  ],
  [
    'a list item that spreads props, returned on a condition',
    (key: string) => `rows.map((row) => { return row.shown ? <Row ${key} {...row} /> : null; })`,
  ],
  [
    'a list item that spreads props, shown on a condition',
    (key: string) => `rows.map((row) => row.shown && <Row ${key} {...row} />)`,
  ],
  ['an element with spread props in an array', (key: string) => `[<Row ${key} {...row} />]`],
])('%s needs a key', (_, list) => {
  expect(reports(`export const shown = ${list('')};`)).toBe(1);
  expect(reports(`export const shown = ${list('key={row.id}')};`)).toBe(0);
});

it.each([
  ['inside a list item', '<li key={row.id}><Row {...row} /></li>'],
  ['drawn by a list item', '<List key={row.id} draw={() => { return <Row {...row} />; }} />'],
])('an element with spread props %s needs no key', (_, item) => {
  expect(reports(`export const shown = rows.map((row) => { return ${item}; });`)).toBe(0);
});
