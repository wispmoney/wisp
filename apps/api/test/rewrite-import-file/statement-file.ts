import type {NormalizedRow} from '@modules/file-import/parsers/parse-result';

export type Piece = {start: number; end: number; afterGap?: boolean};

export type Field = {
	pieces: Piece[];
	role: 'text' | 'name' | 'account' | 'money' | 'mark' | 'date';
	row?: number;
	isCode?: boolean;
	column?: number;
	suffix?: string;
	date?: {format: string; near?: Field};
};

export type Balance = {
	amount: Field;
	mark?: {field: Field; credit: string; debit: string};
	date?: Field;
};

export type ReadText = (field: Field | undefined) => string | null;

export type RowTexts = Pick<
	NormalizedRow,
	'counterpartyName' | 'counterpartyIban' | 'remittanceInformation' | 'description'
>;

export type Row = {
	amount: Field;
	debit?: boolean;
	copies: Field[];
	parts: Field[][];
	balance?: Field;
	balanceIsBefore?: boolean;
	bookingDate?: Field;
	valueDate?: Field;
	transactionDate?: Field;
	texts: (read: ReadText) => RowTexts;
};

export type Statement = {
	currency: string;
	account: (read: ReadText) => string | null;
	opening?: Balance;
	closing?: Balance;
	otherBalances: Balance[];
	rows: Row[];
	notBooked?: Row[];
};

export type StatementFile = {
	text: string;
	encode: (text: string) => Buffer;
	fixedWidth: boolean;
	decimal: '.' | ',';
	unescape: (written: string) => string;
	escape: (value: string) => string;
	fields: Field[];
	statements: Statement[];
};

export const GAP = ' ';

export function written({text}: Pick<StatementFile, 'text'>, field: Field): string {
	return field.pieces.map(({start, end}) => text.slice(start, end)).join('');
}

export function valueOf(file: Pick<StatementFile, 'text' | 'unescape'>, field: Field): string {
	return field.pieces
		.map(({start, end, afterGap}) => (afterGap ? GAP : '') + file.unescape(file.text.slice(start, end)))
		.join('');
}

export function lineOf({text}: Pick<StatementFile, 'text'>, field: Field): number {
	return text.slice(0, field.pieces[0].start).split('\n').length;
}

export function readerOf(file: StatementFile): ReadText {
	return (field) => (field && `${valueOf(file, field)}${field.suffix ?? ''}`.trim()) || null;
}

export function decodeText(bytes: Buffer): Pick<StatementFile, 'text' | 'encode'> {
	try {
		const text = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
		return {text, encode: (edited) => Buffer.from(edited, 'utf8')};
	} catch {
		const decoder = new TextDecoder('windows-1252');
		const characters = Array.from({length: 256}, (_, byte) => decoder.decode(Uint8Array.of(byte)));
		const encode = (edited: string) =>
			Buffer.from(
				[...edited].map((character) => {
					const byte = characters.indexOf(character);
					if (byte < 0) throw new Error(`The file's encoding can't write “${character}”`);
					return byte;
				}),
			);
		return {text: decoder.decode(bytes), encode};
	}
}

export const plain: Pick<StatementFile, 'unescape' | 'escape'> = {
	unescape: (text) => text,
	escape: (value) => value,
};
