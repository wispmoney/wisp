import {type DefaultTreeAdapterMap, parse} from 'parse5';

import {MAX_LAYOUT_COLUMNS} from '../parse-limits';
import {ParseRefusal} from '../parse-result';
import {latin1HeadWithoutBom} from './sniff';
import {type WorkbookCell, type WorkbookSheet} from './workbook-sheet';

type Element = DefaultTreeAdapterMap['element'];
type Node = DefaultTreeAdapterMap['node'];

const WEB_PAGE_START = /^\s*<(?:!doctype\s+html|html)\b/i;
const TABLE_END = /<\/table\s*>/i;
const DECLARED_CHARSET = /<meta\b[^>]*\bcharset\s*=\s*["']?\s*([\w-]+)/i;

export function isWebPage(bytes: Uint8Array): boolean {
	return WEB_PAGE_START.test(latin1HeadWithoutBom(bytes));
}

export function readWebPageTable(bytes: Uint8Array): WorkbookSheet {
	const html = decode(bytes);
	const [table, ...others] = descendants(parse(html), ['table']);
	if (!table || others.length > 0) throw new ParseRefusal('unsupported_format');
	if (!TABLE_END.test(html)) throw new ParseRefusal('parse_failed');
	const rows = descendants(table, ['tr'])
		.map(readCells)
		.filter((cells) => cells.some((cell) => cell !== null));
	return {rows, dateSystem: '1900'};
}

function readCells(row: Element): (WorkbookCell | null)[] {
	const elements = descendants(row, ['td', 'th']);
	if (elements.some(isMerged)) throw new ParseRefusal('unsupported_format');
	const cells = elements.map(textCell);
	if (cells.slice(MAX_LAYOUT_COLUMNS).some((cell) => cell !== null)) throw new ParseRefusal('parse_failed');
	return cells.slice(0, MAX_LAYOUT_COLUMNS);
}

function isMerged({attrs}: Element): boolean {
	return attrs.some(({name, value}) => (name === 'colspan' || name === 'rowspan') && value.trim() !== '1');
}

function textCell(cell: Element): WorkbookCell | null {
	const value = textOf(cell)
		.replace(/[\t\n\f\r ]+/g, ' ')
		.trim();
	return value === '' ? null : {type: 'string', value};
}

function descendants(root: Node, names: readonly string[]): Element[] {
	return nodesIn(root).filter((node): node is Element => 'tagName' in node && names.includes(node.tagName));
}

function textOf(root: Node): string {
	return nodesIn(root)
		.map((node) => {
			if (node.nodeName === 'br') return ' ';
			return 'value' in node ? node.value : '';
		})
		.join('');
}

function nodesIn(root: Node): Node[] {
	const nodes: Node[] = [];
	const waiting: Node[] = [root];
	while (waiting.length > 0) {
		const node = waiting.pop()!;
		if (node !== root) nodes.push(node);
		if ('childNodes' in node) for (const child of [...node.childNodes].reverse()) waiting.push(child);
	}
	return nodes;
}

function decode(bytes: Uint8Array): string {
	try {
		return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
	} catch {
		return decodeAsDeclared(bytes);
	}
}

function decodeAsDeclared(bytes: Uint8Array): string {
	const charset = DECLARED_CHARSET.exec(latin1HeadWithoutBom(bytes))?.[1] ?? 'windows-1252';
	try {
		return new TextDecoder(charset, {fatal: true}).decode(bytes);
	} catch {
		throw new ParseRefusal('parse_failed');
	}
}
