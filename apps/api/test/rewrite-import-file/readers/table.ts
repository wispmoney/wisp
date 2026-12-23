import {findIbans} from '../ibans';
import type {TableColumns} from '../rules';
import type {Balance, Field, ReadText, Row, Statement} from '../statement-file';

export type TableCells = (Field | undefined)[][];

type ByDirection = Exclude<TableColumns['counterpartyIban'], undefined>;

type AccountRows = {cells: (Field | undefined)[]; rows: Row[]; pending: Row[]};

export function tableStatements(
	cells: TableCells,
	columns: TableColumns,
	valueOf: (cell: Field) => string,
): Statement[] {
	const {firstRow, lastRow, notBooked, accountLine, accountColumn, openingBalance, closingBalance} = columns;
	const lines = cells.slice(firstRow, lastRow === undefined ? undefined : lastRow + 1);
	const accounts = new Map<string, AccountRows>();
	const accountLineCells = cells[accountLine ?? -1] ?? [];
	for (const [index, line] of lines.entries()) {
		if (!line.some(Boolean)) continue;
		const marker = notBooked && line[notBooked.column];
		const isPending = marker !== undefined && valueOf(marker).trim().endsWith(notBooked!.text);
		const accountCell = accountColumn === undefined ? undefined : line[accountColumn];
		const written = accountCell ? valueOf(accountCell) : '';
		const account = accounts.get(written) ?? {
			cells: accountCell ? [accountCell] : accountLineCells,
			rows: [],
			pending: [],
		};
		accounts.set(written, account);
		(isPending ? account.pending : account.rows).push(tableRow(line, columns, {index, isPending, valueOf}));
	}
	const balanceAt = (place: typeof openingBalance): Balance | undefined =>
		place && {amount: Object.assign(cells[place.line][place.column]!, {role: 'money'})};
	return [...accounts.values()].map(({rows, pending, cells: accountCells}) => ({
		currency: columns.currency,
		account: (read) => accountIn(accountCells, read),
		opening: balanceAt(openingBalance),
		closing: balanceAt(closingBalance),
		otherBalances: [],
		rows,
		notBooked: pending,
	}));
}

function accountIn(cells: (Field | undefined)[], read: ReadText): string | null {
	return cells.map((cell) => ibanIn(read(cell))).find(Boolean) ?? null;
}

function ibanIn(text: string | null): string | null {
	return findIbans(text ?? '')[0]?.text.replaceAll(' ', '') ?? null;
}

type RowPlace = {index: number; isPending: boolean; valueOf: (cell: Field) => string};

function tableRow(line: (Field | undefined)[], columns: TableColumns, {index, isPending, valueOf}: RowPlace): Row {
	for (const [column, cell] of line.entries()) if (cell) Object.assign(cell, {row: index, column});
	const as = (column: number | undefined, role: Field['role'], date?: Field['date']) => {
		const cell = column === undefined ? undefined : line[column];
		return cell && Object.assign(cell, {role, date});
	};
	const asDate = (column: number | undefined) => {
		const cell = column === undefined ? undefined : line[column];
		if (isPending && cell && !/\d/.test(valueOf(cell))) return undefined;
		return as(column, 'date', {format: columns.dateFormat});
	};
	const {counterpartyName, counterpartyIban, description, balance} = columns;
	const balanceIsBefore = typeof balance === 'object';
	const {column, debit} = amountIn(line, columns.amount, valueOf);
	const amount = as(column, 'money');
	if (!amount) throw new Error(`Row ${index + 1} has no amount`);
	as(counterpartyName?.moneyIn, 'name');
	as(counterpartyName?.moneyOut, 'name');
	const isOut = debit || valueOf(amount).includes('-');
	const sideOf = (side: ByDirection | undefined) => {
		if (typeof side !== 'object') return line[side ?? -1];
		return line[isOut ? side.moneyOut : side.moneyIn];
	};
	return {
		amount,
		debit,
		copies: columns.amountCopies.flatMap((copy) => as(copy, 'money') ?? []),
		parts: [],
		balance: as(balanceIsBefore ? balance.before : balance, 'money'),
		balanceIsBefore,
		bookingDate: asDate(columns.bookingDate),
		valueDate: asDate(columns.valueDate),
		transactionDate: asDate(columns.transactionDate),
		texts: (read) => ({
			counterpartyName: read(sideOf(counterpartyName)),
			counterpartyIban: ibanIn(read(sideOf(counterpartyIban))),
			remittanceInformation: null,
			description: description.flatMap((column) => read(line[column]) ?? []).join(' ') || null,
		}),
	};
}

function amountIn(
	line: (Field | undefined)[],
	amount: TableColumns['amount'],
	valueOf: (cell: Field) => string,
): {column: number; debit: boolean} {
	if (typeof amount === 'number') return {column: amount, debit: false};
	if ('direction' in amount) {
		const direction = valueOf(line[amount.direction]!).trim();
		if (direction !== amount.moneyIn && direction !== amount.moneyOut)
			throw new Error('A row says neither money in nor money out');
		return {column: amount.column, debit: direction === amount.moneyOut};
	}
	const isFilled = (column: number) => /[1-9]/.test(line[column] ? valueOf(line[column]) : '');
	const isOut = isFilled(amount.moneyOut);
	if (isOut && isFilled(amount.moneyIn)) throw new Error('A row holds money in and money out');
	const column = isOut ? amount.moneyOut : amount.moneyIn;
	return {column, debit: isOut && !valueOf(line[column]!).includes('-')};
}
