import type {
	BankImportCorrectedLayoutProposal,
	BankImportDateExample,
	BankImportFileColumn,
	BankImportLayoutColumn,
	BankImportLayoutMapping,
	BankImportLayoutPreview,
	BankImportLayoutPreviewRow,
	BankImportLayoutProposal as BankImportLayoutProposalResponse,
} from '@wisp/contracts';
import {createHash} from 'node:crypto';

import {NormalizedRow, NormalizedStatement} from '../parsers/parse-result';
import {CsvByDirection, CsvLayout, csvLayoutColumnCount} from '../parsers/tables/csv-layout';
import {dateReadings, textCell} from '../parsers/tables/table-cell';
import {TableSample} from '../parsers/tables/table-sample';
import {readInEveryFormat} from '../parsers/values/dates';
import {amountScale, formatUnits, parseDecimal} from '../parsers/values/decimal';
import {PreviewOutcome} from '../runner/parse-runner';
import {BankImportLayoutProposal} from './bank-import-layout-proposal.entity';

const PREVIEW_FIRST_ROWS = 5;
const PREVIEW_LAST_ROWS = 2;

export function proposalView(
	proposal: BankImportLayoutProposal,
	layout: CsvLayout,
	header: string[] | null,
	currencyNeeded: boolean,
	defaultCurrency: string,
	preview: Extract<PreviewOutcome, {ok: true}>,
): BankImportCorrectedLayoutProposal {
	return {
		id: proposal.id,
		expiresAt: proposal.expiresAt.toISOString(),
		currencyNeeded,
		defaultCurrency,
		mapping: mappingOf(layout, header),
		version: layoutVersion(layout, currencyNeeded),
		dateExample: dateExampleOf(preview.dateExample),
		dateCheck: preview.dateCheck,
		endCheck: endCheckOf(layout, preview.endsInAmount),
		preview: previewOf(preview.statements),
	};
}

export function fileColumnsOf(
	layout: CsvLayout,
	{header, examples}: Pick<TableSample, 'header' | 'examples'>,
): BankImportFileColumn[] {
	return Array.from({length: csvLayoutColumnCount(layout)}, (_, index) => ({
		column: index + 1,
		header: header?.[index] || null,
		example: examples[index]?.text ?? null,
		readAs: examples[index]?.readAs ?? {},
		isDayCount: examples[index]?.isDayCount ?? false,
	}));
}

function dateExampleOf({written, date}: {written: string; date: string}): BankImportDateExample {
	const readAs = dateReadings(textCell(written));
	const isDayCount = Object.keys(readAs).length === 0;
	return {written, date, readAs: isDayCount ? readInEveryFormat(date) : readAs, isDayCount};
}

// PostgreSQL: jsonb keeps an object's keys in an order of its own.
const inKeyOrder = (_key: string, value: unknown) =>
	value !== null && typeof value === 'object' && !Array.isArray(value)
		? Object.fromEntries(Object.entries(value).sort(([left], [right]) => (left < right ? -1 : 1)))
		: value;

export function layoutVersion(layout: CsvLayout, currencyNeeded: boolean): string {
	return createHash('sha256').update(JSON.stringify({layout, currencyNeeded}, inKeyOrder)).digest('hex');
}

function endCheckOf(layout: CsvLayout, endsInAmount: boolean): BankImportLayoutProposalResponse['endCheck'] {
	if (layout.endsWithLineBreak !== false) return null;
	if (layout.skipAfter) return 'lastLine';
	return endsInAmount ? 'lastAmount' : null;
}

export function mappingOf(layout: CsvLayout, header: readonly string[] | null): BankImportLayoutMapping {
	const columns: BankImportLayoutColumn[] = [];
	const add = (field: BankImportLayoutColumn['field'], column: number | undefined) => {
		if (column !== undefined) columns.push({field, column: column + 1, header: header?.[column] || null});
	};
	const addByDirection = (field: BankImportLayoutColumn['field'], column: number | CsvByDirection | undefined) => {
		if (typeof column !== 'object') return add(field, column);
		for (const onlyFor of ['moneyIn', 'moneyOut'] as const) {
			columns.push({field, column: column[onlyFor] + 1, header: header?.[column[onlyFor]] || null, onlyFor});
		}
	};
	add('date', layout.bookingDate);
	add('transactionDate', layout.transactionDate);
	add('valueDate', layout.valueDate);
	add('settlementDate', layout.yearlessSettlementDate);
	const {amount} = layout;
	if (amount.kind === 'debitCredit') {
		add('moneyOut', amount.debitColumn);
		add('moneyIn', amount.creditColumn);
	} else {
		add('amount', amount.column);
		if (amount.kind === 'direction') add('direction', amount.directionColumn);
	}
	add('balance', layout.balance?.column);
	if ('column' in layout.currency) add('currency', layout.currency.column);
	add('account', layout.accountIban);
	addByDirection('counterparty', layout.counterpartyName);
	addByDirection('counterpartyAccount', layout.counterpartyIban);
	for (const column of layout.description) add('description', column);
	add('pending', layout.pendingColumn);
	return {
		columns,
		amount: amount.kind,
		direction: amount.kind === 'direction' ? {moneyOut: amount.debit, moneyIn: amount.credit} : null,
		balance: layout.balance?.when ?? null,
		accountLine: layout.accountIbanLine === undefined ? null : layout.accountIbanLine + 1,
		dateFormat: layout.dateFormat,
	};
}

function previewOf(statements: readonly NormalizedStatement[]): BankImportLayoutPreview {
	return previewOfRows(
		statements.flatMap((statement) => statement.rows),
		[...new Set(statements.flatMap(({accountIban}) => (accountIban ? [accountIban] : [])))],
	);
}

export function previewOfRows(rows: readonly NormalizedRow[], accounts: string[]): BankImportLayoutPreview {
	const dates = rows.flatMap((row) => {
		const date = dayOf(row);
		return date ? [date] : [];
	});
	dates.sort();
	const totals = new Map<string, {moneyIn: bigint; moneyOut: bigint; scale: number}>();
	for (const row of rows) {
		const amount = parseDecimal(row.amount, '.')!;
		const total = totals.get(row.currency) ?? {moneyIn: 0n, moneyOut: 0n, scale: 2};
		if (amount.units < 0n) total.moneyOut -= amount.units;
		else total.moneyIn += amount.units;
		total.scale = amountScale({units: 0n, scale: total.scale}, amount);
		totals.set(row.currency, total);
	}
	return {
		rowCount: rows.length,
		dateFrom: dates[0] ?? null,
		dateTo: dates.at(-1) ?? null,
		firstRows: rows.slice(0, PREVIEW_FIRST_ROWS).map(previewRow),
		lastRows: rows.slice(Math.max(PREVIEW_FIRST_ROWS, rows.length - PREVIEW_LAST_ROWS)).map(previewRow),
		totals: [...totals.entries()].map(([currency, {moneyIn, moneyOut, scale}]) => ({
			currency,
			moneyIn: formatUnits(moneyIn, scale),
			moneyOut: formatUnits(moneyOut, scale),
		})),
		accounts,
	};
}

function dayOf(row: NormalizedRow): string | null {
	return row.bookingDate ?? row.valueDate ?? row.transactionDate;
}

export function previewRow(row: NormalizedRow): BankImportLayoutPreviewRow {
	return {
		date: dayOf(row),
		amount: row.amount,
		currency: row.currency,
		counterparty: row.counterpartyName,
		description: row.description,
		balanceAfter: row.balanceAfter,
	};
}
