import {
  BANK_IMPORT_DATE_FORMATS,
  type BankImportDateFormat,
  type BankImportDateReadings,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

export type DateReading = {written: string | null; read: string | null; fits: boolean};
export type DateCell = {
  written: string;
  hasDigits: boolean;
  readAs: BankImportDateReadings;
  isDayCount: boolean;
};

const inDay = (date: string) => format(parseISO(date), 'd\u00a0MMMM');
const inFull = (date: string) => format(parseISO(date), 'd MMMM yyyy');

export const countsDays = ({isDayCount, readAs}: DateCell) =>
  isDayCount || BANK_IMPORT_DATE_FORMATS.every((dateFormat) => readAs[dateFormat]);

const EITHER_WAY = ['DD/MM', 'MM/DD'];

export const bothReadings = ({readAs}: DateCell, dateFormat: BankImportDateFormat) =>
  BANK_IMPORT_DATE_FORMATS.flatMap((other) => {
    const isPair = EITHER_WAY.includes(other.slice(0, 5)) && other.slice(5) === dateFormat.slice(5);
    const date = isPair ? readAs[other] : undefined;
    return date ? [{dateFormat: other, day: inDay(date), read: inFull(date)}] : [];
  });

export function readDate(cell: DateCell, dateFormat: BankImportDateFormat): DateReading {
  const date = cell.readAs[dateFormat];
  return {
    written: countsDays(cell) ? null : cell.written,
    read: date ? inFull(date) : null,
    fits: date !== undefined || !cell.hasDigits,
  };
}
