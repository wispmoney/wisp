import type {BankImportDateFormat, BankImportLayoutProposal} from '@wisp/contracts';
import {addDays, format, isValid, parse, parseISO} from 'date-fns';

export type DateReading = {written: string | null; read: string | null; fits: boolean};
type DateExample = BankImportLayoutProposal['dateExample'];

const inFull = (date: Date) => format(date, 'd MMMM yyyy');

// Excel: a date cell holds a count of days, not the date a person sees.
const EXCEL_DAYS = /^(\d{1,5})(?:\.\d+)?$/;
const excelDays = (text: string) => {
  const days = EXCEL_DAYS.exec(text)?.[1];
  return days === undefined ? null : Number(days);
};

export const dateExampleInWords = ({written, date}: DateExample): DateReading => ({
  written: excelDays(written) === null ? written : null,
  read: inFull(parseISO(date)),
  fits: true,
});

const PARTS: Record<string, string> = {
  YYYY: String.raw`\d{4}`,
  YY: String.raw`\d{2}`,
  MMM: '[A-Za-z]{3,4}',
  MM: String.raw`\d{1,2}`,
  DD: String.raw`\d{1,2}`,
};
const TOKENS = /YYYY|YY|MMM|MM|DD/g;

const patternOf = (dateFormat: string) =>
  dateFormat === 'YYYYMMDD'
    ? String.raw`\d{8}`
    : dateFormat
        .replace(/\./g, String.raw`\.`)
        .replace(/ /g, '[ -]')
        .replace(TOKENS, (token) => PARTS[token]);

function parseWritten(written: string, dateFormat: string) {
  const day = new RegExp(String.raw`^${patternOf(dateFormat)}(?=\.?$|[ T]\d)`).exec(written)?.[0];
  if (day === undefined) return null;
  const date = parse(
    dateFormat.includes('MMM') ? day.replace(/-/g, ' ').replace(/sept/i, 'Sep') : day,
    dateFormat.replace(/Y/g, 'y').replace(/D/g, 'd'),
    new Date(2000, 0, 1),
  );
  return isValid(date) ? date : null;
}

export function readExample(
  example: string,
  dateFormat: BankImportDateFormat,
  known: DateExample,
): DateReading {
  const days = excelDays(example);
  if (days !== null) {
    const knownDays = excelDays(known.written);
    const read = knownDays === null ? null : addDays(parseISO(known.date), days - knownDays);
    return {written: null, read: read && inFull(read), fits: true};
  }
  const date = parseWritten(example, dateFormat);
  return {written: example, read: date && inFull(date), fits: date !== null || !/\d/.test(example)};
}
