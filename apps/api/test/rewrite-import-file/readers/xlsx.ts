import {readZipEntries} from '@modules/file-import/parsers/containers/zip-reader';

import {createZip} from '../../fixtures/statement-file.fixture';
import {digitsOf, isLong} from '../personal-values';
import type {RewriteRules} from '../rules';
import {type Field, type StatementFile, valueOf} from '../statement-file';
import {childrenAt, leavesOf, markupText, readMarkup} from './markup';
import {TableCells, tableStatements} from './table';

const PART_END = '\u0000';
const SHEET = 'xl/worksheets/sheet1.xml';
const SHARED_STRINGS = 'xl/sharedStrings.xml';
const LETTERS = 26;
const READ_PARTS = [
	SHARED_STRINGS,
	'[Content_Types].xml',
	'_rels/.rels',
	'docProps/app.xml',
	'docProps/core.xml',
	'docProps/custom.xml',
	'xl/_rels/workbook.xml.rels',
	'xl/styles.xml',
	'xl/theme/theme1.xml',
	'xl/workbook.xml',
	SHEET,
];
const PROGRAM_PARTS = ['xl/styles.xml', 'xl/theme/theme1.xml'];
const FORMAT_ATTRIBUTES = [
	'ContentType',
	'Extension',
	'Id',
	'PartName',
	'Target',
	'Type',
	'activeCell',
	'appName',
	'bottom',
	'cellComments',
	'defaultColWidth',
	'footer',
	'header',
	'left',
	'max',
	'orientation',
	'pageOrder',
	'pane',
	'r',
	'r:id',
	'ref',
	'right',
	'showObjects',
	'sqref',
	'state',
	'stringRefSyntax',
	't',
	'top',
	'uri',
	'view',
	'width',
	'windowHeight',
	'windowWidth',
	'xml:space',
	'xsi:type',
];

export function readXlsx(bytes: Buffer, {columns}: RewriteRules): StatementFile {
	if (!columns) throw new Error('rewrite.json needs the columns of a workbook');
	const parts = readZipEntries(bytes);
	const unread = parts.find(({name}) => !READ_PARTS.includes(name));
	if (unread) throw new Error(`${unread.name} is a part of the workbook that the tool does not read`);
	const text = parts.map(({content}) => content.toString('utf8')).join(PART_END);
	const encode = (edited: string) => {
		const contents = edited.split(PART_END);
		return createZip(parts.map(({name}, index) => ({name, content: contents[index]})));
	};
	if (encode(text).compare(createZip(parts)) !== 0) throw new Error('The workbook holds a part that is not text');

	const strings: (Field | undefined)[] = [];
	const cells: TableCells = [];
	const fields: Field[] = [];
	let offset = 0;
	let sheet: ReturnType<typeof readMarkup> | undefined;
	for (const {name, content} of parts) {
		const part = content.toString('utf8');
		const markup = readMarkup(part, new Set());
		if (!PROGRAM_PARTS.includes(name)) markup.fields.push(...attributeTexts(part));
		for (const field of markup.fields) {
			field.pieces = field.pieces.map(({start, end}) => ({start: start + offset, end: end + offset}));
		}
		offset += part.length + PART_END.length;
		if (name === SHARED_STRINGS) {
			strings.push(...childrenAt(markup.root, 'sst', 'si').map((item) => leavesOf(item)[0]));
		}
		if (name === SHEET) sheet = markup;
		fields.push(...markup.fields);
	}
	if (!sheet) throw new Error('The workbook has no first sheet');
	const references = new Set<Field>();
	for (const line of childrenAt(sheet.root, 'worksheet', 'sheetData', 'row')) {
		const row = Number(/\br="(\d+)"/.exec(line.attributes)![1]) - 1;
		cells[row] = [];
		for (const cell of line.children) {
			const [leaf] = leavesOf(cell);
			if (!leaf) continue;
			const isShared = /\bt="s"/.test(cell.attributes);
			if (isShared) references.add(leaf);
			const [{start, end}] = leaf.pieces;
			cells[row][columnOf(cell.attributes)] = isShared ? strings[Number(text.slice(start, end))] : leaf;
		}
	}
	return {
		text,
		encode,
		...markupText,
		decimal: columns.decimal,
		fields: fields.filter((field) => !references.has(field)),
		statements: tableStatements(
			Array.from(cells, (line) => Array.from(line ?? [])),
			columns,
			(cell) => valueOf({text, ...markupText}, cell),
		),
	};
}

function attributeTexts(part: string): Field[] {
	return [...part.matchAll(/<\w(?:[^>"']|"[^"]*"|'[^']*')*>/g)].flatMap(({0: tag, index: tagStart}) =>
		[...tag.matchAll(/([\w:]+)=(["'])(.*?)\2/g)].flatMap(({0: attribute, 1: name, 3: value, index}): Field[] => {
			const isFormat =
				/^xmlns\b/.test(name) || FORMAT_ATTRIBUTES.includes(name) || /^(?:true|false)$/.test(value);
			const end = tagStart + index + attribute.length - 1;
			return !isFormat && (/\p{L}{2}/u.test(value) || isLong(digitsOf(value)))
				? [{pieces: [{start: end - value.length, end}], role: 'text'}]
				: [];
		}),
	);
}

function columnOf(attributes: string): number {
	const [, letters] = /\br="([A-Z]+)\d+"/.exec(attributes)!;
	return [...letters].reduce((column, letter) => column * LETTERS + letter.charCodeAt(0) - 64, 0) - 1;
}
