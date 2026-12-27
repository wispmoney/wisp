import {BANK_LIST, OTHER_BANK_EXPORT_STEPS, OTHER_BANK_ID} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {exportWays, spreadsheetCanChange} from '../../src/features/file-import/utils/export-ways';
import {ownBanks} from '../../src/features/file-import/utils/own-banks';

const bank = (id: string) => BANK_LIST.find((listed) => listed.id === id)!;
const places = (id: string, onPhone: boolean) => {
  const {first, other} = exportWays(bank(id), onPhone);
  return [first.place, other?.place];
};

test("a bank's app steps come first on a phone and its website's on a computer; a single way is first on both", () => {
  expect(places('ing-nl', true)).toEqual(['app', 'website']);
  expect(places('ing-nl', false)).toEqual(['website', 'app']);
  for (const onPhone of [true, false]) {
    expect(places('revolut', onPhone)).toEqual(['app', undefined]);
    expect(places('rabobank', onPhone)).toEqual(['website', undefined]);
    expect(exportWays(null, onPhone)).toEqual({
      first: {place: 'website', steps: OTHER_BANK_EXPORT_STEPS},
    });
  }
});

test('a spreadsheet can change a file that is or may be text, and one of an unknown kind, but no other', () => {
  const files = [...new Set(BANK_LIST.map(({exportSteps}) => exportSteps.file))];
  expect(files.filter((file) => !spreadsheetCanChange(file)).sort()).toEqual([
    'Excel',
    'Excel (.xls or .xlsx)',
    'Excel (.xlsx)',
    'MT940 or CAMT.053',
    'Microsoft Money OFX',
    'Money (.ofx)',
    'OFX',
  ]);
  expect(files.filter(spreadsheetCanChange).sort()).toEqual([
    'CAMT.053 or TXT (not XLS)',
    'CSV',
    'CSV (an Excel file is not read)',
    'CSV or Excel (.xlsx)',
    'CSV, or CAMT once GLS Bank turns it on for your account when you ask in the "Postfach" (mailbox)',
    'CSV-CAMT V2 (or CSV-MT940)',
    'CSV-Datei (not the Excel document)',
    'format OFX or tableur CSV',
  ]);
  expect(spreadsheetCanChange(undefined)).toBe(true);
});

test('own banks are the banks picked for an import, or the only bank its layout belongs to, newest first', () => {
  const imported = (bankId: string | null, layout: string | null, day: number) => ({
    bankId,
    layout,
    createdAt: `2026-11-0${day}T09:00:00.000Z`,
  });
  const shared = BANK_LIST.find(({layouts}) => layouts.includes('atruvia'))!.layouts[0];
  expect(
    ownBanks([
      imported('rabobank', null, 2),
      imported(null, 'ing-nl', 4),
      imported('rabobank', null, 3),
      imported(OTHER_BANK_ID, null, 5),
      imported(null, shared, 6),
      imported(null, null, 7),
    ]),
  ).toEqual([
    {bank: bank('ing-nl'), importedAt: '2026-11-04T09:00:00.000Z'},
    {bank: bank('rabobank'), importedAt: '2026-11-03T09:00:00.000Z'},
  ]);
});
