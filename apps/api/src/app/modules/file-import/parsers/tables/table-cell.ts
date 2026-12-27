import type {BankImportDateFormat, BankImportDateReadings} from '@wisp/contracts';

import {type WorkbookSheet} from '../containers/workbook-sheet';
import {DATE_FORMATS, type DateSystem, serialDate, tryParseDate} from '../values/dates';

export type TableCell = {text: string; number: false} | {text: string; number: true; dateSystem: DateSystem};

export const textCell = (text: string): TableCell => ({text, number: false});

export function toCells(records: readonly (readonly string[])[]): TableCell[][] {
	return records.map((record) => record.map(textCell));
}

export function workbookCells({rows, dateSystem}: WorkbookSheet): TableCell[][] {
	return rows.map((row) =>
		trimRow(
			row.map((cell): TableCell =>
				cell?.type === 'number' ? {text: cell.value, number: true, dateSystem} : textCell(cell?.value ?? ''),
			),
		),
	);
}

export function trimRow(row: TableCell[]): TableCell[] {
	let width = row.length;
	while (width > 0 && row[width - 1].text.trim() === '') width--;
	return row.slice(0, width);
}

export function dateOf(cell: TableCell, dateFormat: BankImportDateFormat): string | null {
	return cell.number ? serialDate(Number(cell.text), cell.dateSystem) : tryParseDate(cell.text.trim(), dateFormat);
}

export function dateReadings(cell: TableCell): BankImportDateReadings {
	return Object.fromEntries(
		DATE_FORMATS.flatMap((format) => {
			const date = dateOf(cell, format);
			return date ? [[format, date]] : [];
		}),
	);
}
