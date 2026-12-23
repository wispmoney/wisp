import {CURRENCY_CODE} from './currency-codes';

export type CsvLayout = CsvLayoutColumns & (CsvTextTable | CsvWorkbookTable);

export type CsvTextTable = {
	source?: 'text';
	delimiter: CsvDelimiter;
	quote: '"' | "'";
	encoding: CsvTextEncoding;
};

export type CsvWorkbookTable = {source: 'xlsx'};

type CsvLayoutColumns = {
	id: string;
	bank: string;
	recognize: CsvHeaderRecognition | CsvHeaderlessRecognition;
	skipBefore?: number;
	skipAfter?: number;
	endsWithLineBreak?: boolean;
	decimalMark: ',' | '.';
	amountStyle?: {thousandsSeparator: CsvThousandsSeparator | null};
	dateFormat: CsvDateFormat;
	accountIban?: number;
	accountIbanMayBeBlank?: true;
	accountNameColumn?: number;
	formulaGuard?: true;
	accountIbanLine?: number;
	oneAccountColumn?: number;
	currency: {column: number} | {fixed: string};
	bookingDate: number;
	valueDate?: number;
	transactionDate?: number;
	amount: CsvAmount;
	balance?: {column: number; when: 'after' | 'before'};
	counterpartyName?: number | CsvByDirection;
	counterpartyIban?: number | CsvByDirection;
	pendingColumn?: number;
	yearlessSettlementDate?: number;
	bookedWords?: {column: number; words: string[]};
	description: number[];
	continuationColumn?: number;
	textSpills?: true;
	bankTransactionCode?: number;
};

/**
 * CSV: a statement with payer and payee columns holds the account holder on one side of every row and the other
 * party on the other.
 */
export type CsvByDirection = {moneyIn: number; moneyOut: number};

export const PENDING_WORDS: ReadonlySet<string> = new Set([
	'pending',
	'vorgemerkt',
	'umsatz vorgemerkt',
	'offen',
	'nicht gebucht',
	'in bearbeitung',
	'en attente',
	'in sospeso',
	'autorizzato',
	'pendiente',
]);

const PENDING_SUFFIXES: readonly string[] = ['transakcja nierozliczona'];

const BALANCE_LINE_TEXTS = {
	opening: ['saldo iniziale', 'saldo inicial', 'solde initial', 'opening balance', 'anfangssaldo', 'beginsaldo'],
	closing: ['saldo finale', 'saldo final', 'solde final', 'closing balance', 'endsaldo', 'eindsaldo'],
} as const;

export type BalanceLine = keyof typeof BALANCE_LINE_TEXTS;

export function balanceLineOf(value: string): BalanceLine | null {
	const text = value
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim()
		.toLowerCase();
	const lines: readonly BalanceLine[] = ['opening', 'closing'];
	return lines.find((line) => (BALANCE_LINE_TEXTS[line] as readonly string[]).includes(text)) ?? null;
}

export function isPendingWord(value: string): boolean {
	return PENDING_WORDS.has(value.trim().toLowerCase());
}

export function isNotBooked(cells: readonly string[], layout: CsvLayout): boolean {
	const cell = (column: number) => cells[column] ?? '';
	const {bookedWords} = layout;
	return (
		[layout.pendingColumn, layout.yearlessSettlementDate].some(
			(column) => column !== undefined && isPendingWord(cell(column)),
		) ||
		(bookedWords !== undefined && !bookedWords.words.includes(cell(bookedWords.column))) ||
		layout.description.some((column) =>
			PENDING_SUFFIXES.some((suffix) => cell(column).trim().toLowerCase().endsWith(suffix)),
		)
	);
}

export const CSV_TEXT_ENCODINGS = ['utf-8', 'windows-1252', 'windows-1250', 'utf-16le'] as const;
export type CsvTextEncoding = (typeof CSV_TEXT_ENCODINGS)[number];

const UTF16LE_BOM = [0xff, 0xfe];

export function decodeTable(bytes: Uint8Array, encoding: CsvTextEncoding): string | null {
	if (encoding === 'utf-16le') {
		if (bytes[0] !== UTF16LE_BOM[0] || bytes[1] !== UTF16LE_BOM[1]) return null;
		try {
			return new TextDecoder('utf-16le', {fatal: true}).decode(bytes);
		} catch {
			return null;
		}
	}
	try {
		return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
	} catch {
		return encoding === 'utf-8' ? null : new TextDecoder(encoding).decode(bytes);
	}
}

/**
 * Windows-1250: reads signs Western text writes (`¡`, `£`, `¥`, `¼`, `¾`, `¿`) as letters, so they are no evidence of
 * it.
 */
const WESTERN_SIGNS = new Set([0xa1, 0xa3, 0xa5, 0xbc, 0xbe, 0xbf]);

/** Windows-1252: Polish, Czech and Hungarian letters such as `ł`, `ą` and `Ż` are symbols in it (`³`, `¹`, `¯`). */
export function detectEncoding(bytes: Uint8Array): CsvTextEncoding {
	if (bytes[0] === UTF16LE_BOM[0] && bytes[1] === UTF16LE_BOM[1]) return 'utf-16le';
	if (decodeTable(bytes, 'utf-8') !== null) return 'utf-8';
	const westernText = new TextDecoder('windows-1252');
	const centralText = new TextDecoder('windows-1250');
	const letter = /\p{L}/u;
	let central = 0;
	let western = 0;
	for (const byte of new Set(bytes.filter((value) => value >= 0x80 && !WESTERN_SIGNS.has(value)))) {
		const one = Uint8Array.of(byte);
		const centralLetter = letter.test(centralText.decode(one));
		const westernLetter = letter.test(westernText.decode(one));
		if (centralLetter && !westernLetter) central++;
		else if (westernLetter && !centralLetter) western++;
	}
	return central >= 2 && central > western ? 'windows-1250' : 'windows-1252';
}

export const CSV_DELIMITERS = [',', ';', '\t', '|'] as const;
export type CsvDelimiter = (typeof CSV_DELIMITERS)[number];
export const CSV_THOUSANDS_SEPARATORS = ['.', ',', ' ', "'"] as const;
export type CsvThousandsSeparator = (typeof CSV_THOUSANDS_SEPARATORS)[number];

export type CsvHeaderRecognition = {
	preamble?: string[][];
	header: string[];
};

export type CsvHeaderlessRecognition = {columnCount: number; accountBankCodes?: string[]};

export const CSV_DATE_FORMATS = [
	'YYYY-MM-DD',
	'YYYYMMDD',
	'DD-MM-YYYY',
	'DD/MM/YYYY',
	'MM/DD/YYYY',
	'DD.MM.YYYY',
	'YYYY/MM/DD',
	'DD-MM-YY',
	'DD/MM/YY',
	'MM/DD/YY',
	'DD.MM.YY',
	'DD MMM YYYY',
	'DD MMM YY',
	// apps/api/docs/file-import-formats.md, "Statement file formats": `YYYY.MM.DD` takes a trailing dot (`2026.10.05.`).
	'YYYY.MM.DD',
] as const;
export type CsvDateFormat = (typeof CSV_DATE_FORMATS)[number];

export type CsvAmount =
	| {kind: 'signed'; column: number}
	/** CSV: a card statement may write one signed column: a purchase positive, a refund or repayment negative. */
	| {kind: 'positiveOut'; column: number}
	| {kind: 'direction'; column: number; directionColumn: number; debit: string; credit: string}
	| {kind: 'debitCredit'; debitColumn: number; creditColumn: number};

export type CsvLayoutValidation = {ok: true; layout: CsvLayout} | {ok: false; error: string};

const LAYOUT_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_LAYOUT_ID_LENGTH = 64;
const BANK_CODE = /^[A-Z0-9]{4}$/;
export const MAX_LAYOUT_COLUMNS = 200;
const MAX_TEXT = 200;
export const MAX_SKIP_BEFORE = 50;
export const MAX_SKIP_AFTER = 10;

export function fitsLayoutHeader(header: readonly string[]): boolean {
	return header.length > 0 && header.length <= MAX_LAYOUT_COLUMNS && header.every((cell) => cell.length <= MAX_TEXT);
}

export function isCsvLayoutId(value: unknown): value is string {
	return typeof value === 'string' && value.length <= MAX_LAYOUT_ID_LENGTH && LAYOUT_ID.test(value);
}

export function csvLayoutColumnCount({recognize}: Pick<CsvLayout, 'recognize'>): number {
	return 'header' in recognize ? recognize.header.length : recognize.columnCount;
}

class LayoutProblem extends Error {}

export function validateCsvLayout(value: unknown): CsvLayoutValidation {
	try {
		return {ok: true, layout: layoutOf(value)};
	} catch (error) {
		if (error instanceof LayoutProblem) return {ok: false, error: error.message};
		throw error;
	}
}

function layoutOf(value: unknown): CsvLayout {
	const workbook = isRecord(value) && value.source === 'xlsx';
	const layout = record(value, 'layout', {
		required: [
			'id',
			'bank',
			'recognize',
			...(workbook ? [] : ['delimiter', 'quote', 'encoding']),
			'decimalMark',
			'dateFormat',
			'currency',
			'bookingDate',
			'amount',
			'description',
		],
		optional: [
			'source',
			'skipBefore',
			'skipAfter',
			'endsWithLineBreak',
			'amountStyle',
			'accountIban',
			'accountIbanMayBeBlank',
			'accountNameColumn',
			'formulaGuard',
			'accountIbanLine',
			'oneAccountColumn',
			'valueDate',
			'transactionDate',
			'balance',
			'counterpartyName',
			'counterpartyIban',
			'pendingColumn',
			'yearlessSettlementDate',
			'bookedWords',
			'continuationColumn',
			'textSpills',
			'bankTransactionCode',
		],
	});
	const id = text(layout.id, 'id');
	if (!isCsvLayoutId(id)) throw new LayoutProblem('id');
	const recognize = recognitionOf(layout.recognize);
	const columns = csvLayoutColumnCount({recognize});
	const column = (value: unknown, name: string) => {
		if (!Number.isInteger(value) || (value as number) < 0 || (value as number) >= columns) {
			throw new LayoutProblem(name);
		}
		return value as number;
	};
	const optionalColumn = (value: unknown, name: string) => (value === undefined ? undefined : column(value, name));
	const byDirection = (value: unknown, name: string): number | CsvByDirection | undefined => {
		if (value === undefined || typeof value === 'number') return optionalColumn(value, name);
		const sides = record(value, name, {required: ['moneyIn', 'moneyOut'], optional: []});
		const moneyIn = column(sides.moneyIn, `${name}.moneyIn`);
		const moneyOut = column(sides.moneyOut, `${name}.moneyOut`);
		if (moneyIn === moneyOut) throw new LayoutProblem(name);
		return {moneyIn, moneyOut};
	};
	const skipBefore = count(layout.skipBefore, MAX_SKIP_BEFORE, 'skipBefore');
	if ('preamble' in recognize && skipBefore !== undefined) throw new LayoutProblem('skipBefore');
	const skipAfter = count(layout.skipAfter, MAX_SKIP_AFTER, 'skipAfter');
	const {endsWithLineBreak} = layout;
	if (endsWithLineBreak !== undefined && (typeof endsWithLineBreak !== 'boolean' || workbook)) {
		throw new LayoutProblem('endsWithLineBreak');
	}

	const currencyValue = record(layout.currency, 'currency', {required: [], optional: ['column', 'fixed']});
	const readCurrency = () => {
		if ('column' in currencyValue && !('fixed' in currencyValue)) {
			return {column: column(currencyValue.column, 'currency.column')};
		}
		if (
			'fixed' in currencyValue &&
			!('column' in currencyValue) &&
			typeof currencyValue.fixed === 'string' &&
			CURRENCY_CODE.test(currencyValue.fixed)
		) {
			return {fixed: currencyValue.fixed};
		}
		throw new LayoutProblem('currency');
	};
	const currency = readCurrency();

	const balanceValue =
		layout.balance === undefined
			? undefined
			: record(layout.balance, 'balance', {required: ['column', 'when'], optional: []});
	if (!Array.isArray(layout.description) || layout.description.length > columns) {
		throw new LayoutProblem('description');
	}
	const decimalMark = oneOf(layout.decimalMark, ['.', ','] as const, 'decimalMark');
	const amountStyleValue =
		layout.amountStyle === undefined
			? undefined
			: record(layout.amountStyle, 'amountStyle', {required: [], optional: ['thousandsSeparator']});
	if (amountStyleValue && !('thousandsSeparator' in amountStyleValue)) {
		throw new LayoutProblem('amountStyle: missing thousandsSeparator');
	}
	const thousandsSeparator =
		amountStyleValue && amountStyleValue.thousandsSeparator !== null
			? oneOf(amountStyleValue.thousandsSeparator, CSV_THOUSANDS_SEPARATORS, 'amountStyle.thousandsSeparator')
			: null;
	if (thousandsSeparator === decimalMark) throw new LayoutProblem('amountStyle.thousandsSeparator');

	const accountIban = optionalColumn(layout.accountIban, 'accountIban');
	const oneAccountColumn = optionalColumn(layout.oneAccountColumn, 'oneAccountColumn');
	if (oneAccountColumn !== undefined && accountIban !== undefined) throw new LayoutProblem('oneAccountColumn');
	if (
		layout.accountIbanMayBeBlank !== undefined &&
		(layout.accountIbanMayBeBlank !== true || accountIban === undefined)
	) {
		throw new LayoutProblem('accountIbanMayBeBlank');
	}
	const accountNameColumn = optionalColumn(layout.accountNameColumn, 'accountNameColumn');
	if (accountNameColumn !== undefined && layout.accountIbanMayBeBlank !== true) {
		throw new LayoutProblem('accountNameColumn');
	}
	if (layout.formulaGuard !== undefined && layout.formulaGuard !== true) throw new LayoutProblem('formulaGuard');
	const accountIbanLine = count(layout.accountIbanLine, MAX_SKIP_BEFORE - 1, 'accountIbanLine');
	if (accountIbanLine !== undefined && (accountIban !== undefined || accountIbanLine >= (skipBefore ?? 0))) {
		throw new LayoutProblem('accountIbanLine');
	}
	const continuationColumn = optionalColumn(layout.continuationColumn, 'continuationColumn');
	if (continuationColumn !== undefined && !layout.description.includes(continuationColumn)) {
		throw new LayoutProblem('continuationColumn');
	}
	if (
		layout.textSpills !== undefined &&
		(layout.textSpills !== true ||
			workbook ||
			layout.delimiter === ',' ||
			!('header' in recognize) ||
			!layout.description.includes(recognize.header.length - 1))
	) {
		throw new LayoutProblem('textSpills');
	}
	const valueDate = optionalColumn(layout.valueDate, 'valueDate');
	const transactionDate = optionalColumn(layout.transactionDate, 'transactionDate');
	const validated: CsvLayout = {
		id,
		bank: text(layout.bank, 'bank'),
		recognize,
		...(workbook
			? {source: 'xlsx' as const}
			: {
					...(layout.source === undefined ? {} : {source: oneOf(layout.source, ['text'] as const, 'source')}),
					delimiter: oneOf(layout.delimiter, CSV_DELIMITERS, 'delimiter'),
					quote: oneOf(layout.quote, ['"', "'"] as const, 'quote'),
					encoding: oneOf(layout.encoding, CSV_TEXT_ENCODINGS, 'encoding'),
				}),
		...defined('skipBefore', skipBefore),
		...defined('skipAfter', skipAfter),
		...defined('endsWithLineBreak', endsWithLineBreak),
		decimalMark,
		...(amountStyleValue ? {amountStyle: {thousandsSeparator}} : {}),
		dateFormat: oneOf(layout.dateFormat, CSV_DATE_FORMATS, 'dateFormat'),
		...defined('accountIban', accountIban),
		...(layout.accountIbanMayBeBlank ? {accountIbanMayBeBlank: true as const} : {}),
		...defined('accountNameColumn', accountNameColumn),
		...(layout.formulaGuard ? {formulaGuard: true as const} : {}),
		...defined('accountIbanLine', accountIbanLine),
		...defined('oneAccountColumn', oneAccountColumn),
		currency,
		bookingDate: column(layout.bookingDate, 'bookingDate'),
		...defined('valueDate', valueDate),
		...defined('transactionDate', transactionDate),
		amount: amountOf(layout.amount, column),
		...(balanceValue === undefined
			? {}
			: {
					balance: {
						column: column(balanceValue.column, 'balance.column'),
						when: oneOf(balanceValue.when, ['after', 'before'] as const, 'balance.when'),
					},
				}),
		...defined('counterpartyName', byDirection(layout.counterpartyName, 'counterpartyName')),
		...defined('counterpartyIban', byDirection(layout.counterpartyIban, 'counterpartyIban')),
		...defined('pendingColumn', optionalColumn(layout.pendingColumn, 'pendingColumn')),
		...defined('yearlessSettlementDate', optionalColumn(layout.yearlessSettlementDate, 'yearlessSettlementDate')),
		...(layout.bookedWords === undefined ? {} : {bookedWords: bookedWordsOf(layout.bookedWords, column)}),
		description: layout.description.map((value: unknown) => column(value, 'description')),
		...defined('continuationColumn', continuationColumn),
		...(layout.textSpills ? {textSpills: true as const} : {}),
		...defined('bankTransactionCode', optionalColumn(layout.bankTransactionCode, 'bankTransactionCode')),
	};
	if (validated.textSpills && validated.amount.kind === 'debitCredit') throw new LayoutProblem('textSpills');
	if ('columnCount' in recognize && !checksAThirdColumn(validated, recognize)) {
		throw new LayoutProblem('recognize.columnCount');
	}
	return validated;
}

function amountColumns(amount: CsvAmount): number[] {
	if (amount.kind === 'debitCredit') return [amount.debitColumn, amount.creditColumn];
	if (amount.kind === 'direction') return [amount.column, amount.directionColumn];
	return [amount.column];
}

function checksAThirdColumn(layout: CsvLayout, recognize: {accountBankCodes?: readonly string[]}): boolean {
	if (recognize.accountBankCodes) return layout.accountIban !== undefined;
	const {amount} = layout;
	const taken = new Set([layout.bookingDate, ...amountColumns(amount)]);
	return [
		layout.accountIban,
		'column' in layout.currency ? layout.currency.column : undefined,
		layout.balance?.column,
		layout.valueDate,
		layout.transactionDate,
	].some((column) => column !== undefined && !taken.has(column));
}

function recognitionOf(value: unknown): CsvLayout['recognize'] {
	const recognize = record(value, 'recognize', {
		required: [],
		optional: ['preamble', 'header', 'columnCount', 'accountBankCodes'],
	});
	if ('header' in recognize) {
		if ('columnCount' in recognize || 'accountBankCodes' in recognize) throw new LayoutProblem('recognize');
		const header = cells(recognize.header, 'recognize.header');
		if (!fitsLayoutHeader(header)) throw new LayoutProblem('recognize.header');
		if (recognize.preamble === undefined) return {header};
		if (!Array.isArray(recognize.preamble) || recognize.preamble.length > MAX_SKIP_BEFORE) {
			throw new LayoutProblem('recognize.preamble');
		}
		return {preamble: recognize.preamble.map((row) => cells(row, 'recognize.preamble')), header};
	}
	if ('preamble' in recognize) throw new LayoutProblem('recognize.preamble');
	const {columnCount, accountBankCodes} = recognize;
	if (!Number.isInteger(columnCount) || (columnCount as number) < 1 || (columnCount as number) > MAX_LAYOUT_COLUMNS) {
		throw new LayoutProblem('recognize.columnCount');
	}
	if (accountBankCodes === undefined) return {columnCount: columnCount as number};
	if (
		!Array.isArray(accountBankCodes) ||
		accountBankCodes.length === 0 ||
		!accountBankCodes.every((code) => typeof code === 'string' && BANK_CODE.test(code))
	) {
		throw new LayoutProblem('recognize.accountBankCodes');
	}
	return {columnCount: columnCount as number, accountBankCodes: [...(accountBankCodes as string[])]};
}

function amountOf(value: unknown, column: (value: unknown, name: string) => number): CsvAmount {
	const kind = record(value, 'amount', {required: ['kind'], optional: []}, true).kind;
	if (kind === 'signed' || kind === 'positiveOut') {
		const amount = record(value, 'amount', {required: ['kind', 'column'], optional: []});
		return {kind, column: column(amount.column, 'amount.column')};
	}
	if (kind === 'direction') {
		const amount = record(value, 'amount', {
			required: ['kind', 'column', 'directionColumn', 'debit', 'credit'],
			optional: [],
		});
		const debit = text(amount.debit, 'amount.debit');
		const credit = text(amount.credit, 'amount.credit');
		if (debit === credit) throw new LayoutProblem('amount.credit');
		const amountColumn = column(amount.column, 'amount.column');
		const directionColumn = column(amount.directionColumn, 'amount.directionColumn');
		if (directionColumn === amountColumn) throw new LayoutProblem('amount.directionColumn');
		return {kind, column: amountColumn, directionColumn, debit, credit};
	}
	if (kind === 'debitCredit') {
		const amount = record(value, 'amount', {required: ['kind', 'debitColumn', 'creditColumn'], optional: []});
		const debitColumn = column(amount.debitColumn, 'amount.debitColumn');
		const creditColumn = column(amount.creditColumn, 'amount.creditColumn');
		if (debitColumn === creditColumn) throw new LayoutProblem('amount.creditColumn');
		return {kind, debitColumn, creditColumn};
	}
	throw new LayoutProblem('amount.kind');
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

function record(
	value: unknown,
	name: string,
	{required, optional}: {required: string[]; optional: string[]},
	open = false,
): Record<string, unknown> {
	if (!isRecord(value)) throw new LayoutProblem(name);
	for (const key of required) if (value[key] === undefined) throw new LayoutProblem(`${name}: missing ${key}`);
	if (!open) {
		for (const key of Object.keys(value)) {
			if (!required.includes(key) && !optional.includes(key)) throw new LayoutProblem(`${name}: unknown ${key}`);
		}
	}
	return value;
}

function bookedWordsOf(value: unknown, column: (value: unknown, name: string) => number) {
	const booked = record(value, 'bookedWords', {required: ['column', 'words'], optional: []});
	if (!Array.isArray(booked.words) || booked.words.length === 0) throw new LayoutProblem('bookedWords.words');
	return {
		column: column(booked.column, 'bookedWords.column'),
		words: booked.words.map((word: unknown) => text(word, 'bookedWords.words')),
	};
}

function text(value: unknown, name: string): string {
	if (typeof value !== 'string' || value.trim() === '' || value.length > MAX_TEXT) throw new LayoutProblem(name);
	return value;
}

function count(value: unknown, max: number, name: string): number | undefined {
	if (value === undefined) return undefined;
	if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > max) throw new LayoutProblem(name);
	return value as number;
}

function cells(value: unknown, name: string): string[] {
	if (!Array.isArray(value) || !value.every((cell) => typeof cell === 'string' && cell.length <= MAX_TEXT)) {
		throw new LayoutProblem(name);
	}
	return [...(value as string[])];
}

function oneOf<T extends string>(value: unknown, values: readonly T[], name: string): T {
	if (!(values as readonly unknown[]).includes(value)) throw new LayoutProblem(name);
	return value as T;
}

function defined<K extends string, V>(key: K, value: V | undefined): {[key in K]?: V} {
	return value === undefined ? {} : ({[key]: value} as {[key in K]: V});
}
