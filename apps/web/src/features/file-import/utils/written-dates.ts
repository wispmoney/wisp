import {
  BANK_IMPORT_DATE_FORMATS,
  type BankImportDateExample,
  type BankImportDateFormat,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

export type DateReading = {written: string | null; read: string | null; fits: boolean};
export type DateCell = Pick<BankImportDateExample, 'written' | 'readAs' | 'isDayCount'>;

const inFull = (date: string) => format(parseISO(date), 'd MMMM yyyy');

export const countsDays = ({isDayCount, readAs}: DateCell) =>
  isDayCount || BANK_IMPORT_DATE_FORMATS.every((dateFormat) => readAs[dateFormat]);

export function readDate(cell: DateCell, dateFormat: BankImportDateFormat): DateReading {
  const date = cell.readAs[dateFormat];
  return {
    written: countsDays(cell) ? null : cell.written,
    read: date ? inFull(date) : null,
    fits: date !== undefined || !/\d/.test(cell.written),
  };
}
