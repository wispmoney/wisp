import {isValidIban} from '@modules/banking/own-transfer/iban';

import {Balance, Field, Piece, Row, Statement, StatementFile, decodeText, plain} from '../statement-file';

const TAG = /^:(\d{2}[A-Z]?):/;
const ONE_LINE_TAG = /^(?:20|25|28C|6[0245][FM]?)$/;
const BALANCE = /^([CD])(\d{6})([A-Z]{3})(\d+,\d*)$/;
const ENTRY = /^(\d{6})(\d{4})?(R?[CD])([A-Z]?)(\d+,\d*)([A-Z][A-Z0-9]{3})(.*)$/;
const SUBFIELD = /\?(\d\d)([^?]*)/g;
const CODED_VALUE = /\/(REMI|BENM|ORDP|CHGS|OCMT)\/(.*?)(?=\/(?:REMI|BENM|ORDP|CHGS|OCMT)\/|$)/g;
const BEFORE_CODES = /^()(?!\/(?:REMI|BENM|ORDP|CHGS|OCMT)\/)(.+?)(?=\/(?:REMI|BENM|ORDP|CHGS|OCMT)\/)/g;
const FULL_SUBFIELD = 27;
const KEYWORD = /^(?:EREF|KREF|MREF|CRED|DEBT|SVWZ|ABWA|ABWE)\+/;

type Line = {start: number; text: string};
type TaggedField = {tag: string; lines: Line[]};
type CodedValue = {code: string; value: string; pieces: Piece[]};
type Information = {informationFields: Field[]; texts: Row['texts']};

export function readMt940(bytes: Buffer): StatementFile {
	const {text, encode} = decodeText(bytes);
	const fields: Field[] = [];
	const statements: Statement[] = [];
	const add = (field: Field) => {
		fields.push(field);
		return field;
	};
	const addLine = ({start, text: line}: Line, role: Field['role'] = 'text', row?: number) =>
		line.trim() ? add({pieces: [{start, end: start + line.length}], role, row}) : undefined;
	let row = -1;

	for (const {tag, lines} of taggedFields(text)) {
		const [first] = lines;
		const statement = statements.at(-1);
		if (ONE_LINE_TAG.test(tag)) lines.slice(1).forEach((line) => addLine(line));
		if (tag === '20') {
			addLine(first);
			statements.push({currency: '', account: () => null, otherBalances: [], rows: []});
		} else if (!statement) {
			lines.forEach((line) => addLine(line));
		} else if (tag === '25') {
			const account = addLine(first, 'account');
			statement.account = (read) => read(account);
		} else if (tag === '61') {
			const entry = readEntry(lines, ++row);
			[entry.valueDate, entry.bookingDate, entry.amount].forEach((field) => add(field!));
			lines.slice(1).forEach((line) => addLine(line, 'text', row));
			addLine(entry.references, 'text', row);
			statement.rows.push(entry);
		} else if (tag === '86' && statement.rows.length > 0 && !statement.closing) {
			const {informationFields, texts} = readInformation(lines, row);
			informationFields.forEach(add);
			statement.rows.at(-1)!.texts = texts;
		} else if (/^6/.test(tag)) {
			const {balance, currency} = readBalance(first);
			[balance.mark!.field, balance.date!, balance.amount].forEach(add);
			statement.currency = currency;
			if (tag.startsWith('60')) statement.opening = balance;
			else if (tag.startsWith('62')) statement.closing = balance;
			else statement.otherBalances.push(balance);
		} else if (tag !== '28C') {
			lines.forEach((line) => addLine(line));
		}
	}
	return {text, encode, fixedWidth: true, decimal: ',', ...plain, fields, statements};
}

function taggedFields(text: string): TaggedField[] {
	const fields: TaggedField[] = [{tag: '', lines: []}];
	for (const {0: line, index} of text.matchAll(/[^\r\n]+/g)) {
		const [marker, tag] = TAG.exec(line) ?? [];
		if (marker) fields.push({tag, lines: [{start: index + marker.length, text: line.slice(marker.length)}]});
		else if (line !== '-') fields.at(-1)!.lines.push({start: index, text: line});
	}
	return fields.filter(({lines}) => lines.length > 0);
}

function placed({start}: Line, groups: readonly (string | undefined)[], group: number, role: Field['role']): Field {
	const from = start + groups.slice(1, group).join('').length;
	return {pieces: [{start: from, end: from + groups[group]!.length}], role};
}

function readBalance(line: Line): {balance: Balance; currency: string} {
	const groups = BALANCE.exec(line.text);
	if (!groups) throw new Error('A balance does not read as an MT940 balance');
	const balance = {
		mark: {field: placed(line, groups, 1, 'mark'), credit: 'C', debit: 'D'},
		date: {...placed(line, groups, 2, 'date'), date: {format: 'YYMMDD'}},
		amount: placed(line, groups, 4, 'money'),
	};
	return {balance, currency: groups[3]};
}

function readEntry([line]: Line[], row: number): Row & {references: Line} {
	const groups = ENTRY.exec(line.text);
	if (!groups) throw new Error(`Entry ${row + 1} does not read as an MT940 entry`);
	const [, , entryDay, mark, , , , references] = groups;
	const valueDate: Field = {...placed(line, groups, 1, 'date'), date: {format: 'YYMMDD'}, row};
	return {
		amount: {...placed(line, groups, 5, 'money'), row},
		debit: mark.endsWith('D') !== mark.startsWith('R'),
		copies: [],
		parts: [],
		valueDate,
		bookingDate: entryDay
			? {...placed(line, groups, 2, 'date'), date: {format: 'MMDD', near: valueDate}, row}
			: valueDate,
		texts: () => ({
			counterpartyName: null,
			counterpartyIban: null,
			remittanceInformation: null,
			description: null,
		}),
		references: {start: line.start + line.text.length - references.length, text: references},
	};
}

function readInformation(lines: Line[], row: number): Information {
	const joined = lines.map(({text}) => text).join('');
	if (/^\d{3}\?\d\d/.test(joined)) return subfieldInformation(valuesOf(lines, SUBFIELD), row);
	const coded = valuesOf(lines, CODED_VALUE);
	if (coded.length > 0) return codedInformation(coded, valuesOf(lines, BEFORE_CODES), row);
	return plainInformation(lines, row);
}

const clean = (text: string | null) => text?.replace(/\s+/g, ' ').trim() || null;

function plainInformation(lines: Line[], row: number): Information {
	const informationFields = lines
		.filter(({text}) => text.trim())
		.map(({start, text}): Field => ({pieces: [{start, end: start + text.length}], role: 'text', row}));
	return {
		informationFields,
		texts: (read) => ({
			counterpartyName: null,
			counterpartyIban: null,
			remittanceInformation: null,
			description: informationFields.map(read).join(' ') || null,
		}),
	};
}

function codedInformation(values: CodedValue[], before: CodedValue[], row: number): Information {
	const fields = values.map(({code, pieces}): [string, Field] => [
		code,
		{pieces, role: /^(?:BENM|ORDP)$/.test(code) ? 'name' : 'text', row},
	]);
	const coded = new Map(fields);
	const beforeBank = (value: string | null) => value?.split(/\/+BENB\//)[0] ?? null;
	return {
		informationFields: [
			...before.map(({pieces}): Field => ({pieces, role: 'text', row})),
			...fields.map(([, field]) => field),
		].filter(({pieces}) => pieces.length > 0),
		texts: (read) => {
			const party = beforeBank(read(coded.get('BENM') ?? coded.get('ORDP'))) ?? '';
			const ending = party.split(/[?\s]/).slice(1).at(-1) ?? '';
			const counterpartyIban = isValidIban(ending) ? ending : null;
			const name = counterpartyIban ? party.slice(0, -ending.length) : party;
			return {
				counterpartyName: clean(name.split('?')[0]),
				counterpartyIban,
				remittanceInformation: beforeBank(read(coded.get('REMI'))),
				description: clean(fields.map(([, field]) => beforeBank(read(field)) ?? '').join(' ')),
			};
		},
	};
}

function subfieldInformation(subfields: CodedValue[], row: number): Information {
	const named = new Map<string, Field>();
	const purpose: {keyword: string; field: Field}[] = [];
	let previous: CodedValue | undefined;
	for (const subfield of subfields) {
		const {code, value, pieces} = subfield;
		if (pieces.length === 0) continue;
		if (/^(?:2\d|6[0-3])$/.test(code)) {
			const keyword = KEYWORD.exec(value)?.[0] ?? '';
			if (keyword || purpose.length === 0) {
				purpose.push({keyword, field: {pieces: piecesFrom(pieces, keyword.length), role: 'text', row}});
			} else {
				append(purpose.at(-1)!.field, subfield, previous!);
			}
			previous = subfield;
			continue;
		}
		const group = code === '33' || /^7\d$/.test(code) ? `${code[0]}*` : code.replace('32', '3*');
		const field = named.get(group);
		if (field) append(field, subfield, subfields[subfields.indexOf(subfield) - 1]);
		else named.set(group, {pieces, role: group === '3*' ? 'name' : 'text', row});
	}
	return {
		informationFields: [...named.values(), ...purpose.map(({field}) => field)].filter(
			({pieces}) => pieces.length > 0,
		),
		texts: (read) => {
			const elements = purpose.map(({keyword, field}) => ({keyword, text: `${keyword}${read(field) ?? ''}`}));
			const payment = elements.find(({keyword}) => keyword === 'SVWZ+');
			const hasKeywords = elements.some(({keyword}) => keyword);
			const whole = elements.map(({text}) => text).join(' ');
			return {
				counterpartyName: clean(read(named.get('3*'))),
				counterpartyIban: read(named.get('31')),
				remittanceInformation: hasKeywords ? clean(payment?.text.slice('SVWZ+'.length) ?? null) : clean(whole),
				description: clean(`${read(named.get('00')) ?? ''} ${whole}`),
			};
		},
	};
}

function append(field: Field, {pieces: [first, ...rest]}: CodedValue, previous: CodedValue): void {
	field.pieces.push({...first, afterGap: previous.value.length < FULL_SUBFIELD}, ...rest);
}

function valuesOf(lines: Line[], pattern: RegExp): CodedValue[] {
	const joined = lines.map(({text}) => text).join('');
	const offsets = lines.flatMap(({start, text}) => [...text].map((_, index) => start + index));
	return [...joined.matchAll(pattern)].map(({0: written, 1: code, 2: value, index}) => {
		const pieces: Piece[] = [];
		for (const offset of offsets.slice(index + written.length - value.length, index + written.length)) {
			if (pieces.at(-1)?.end === offset) pieces.at(-1)!.end++;
			else pieces.push({start: offset, end: offset + 1});
		}
		return {code, value, pieces};
	});
}

function piecesFrom(pieces: Piece[], length: number): Piece[] {
	const [first, ...rest] = pieces;
	if (!first || length === 0) return pieces;
	const own = first.end - first.start;
	return own > length ? [{...first, start: first.start + length}, ...rest] : piecesFrom(rest, length - own);
}
