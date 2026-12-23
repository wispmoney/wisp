import type {Field, StatementFile} from '../statement-file';

export type Element = {name: string; attributes: string; children: Element[]; leaf?: Field};

const TOKEN = /<!--([^]*?)--!?>|<\?[^>]*\?>|<(\/?)(?:\w+:)?([\w.]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+/g;
const ENTITIES: Record<string, string> = {'&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&amp;': '&'};

export const markupText: Pick<StatementFile, 'fixedWidth' | 'unescape' | 'escape'> = {
	fixedWidth: false,
	unescape: (text) => text.replace(/&(?:lt|gt|quot|apos|amp);/g, (entity) => ENTITIES[entity]),
	escape: (value) => value.replace(/[&<>]/g, (character) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'})[character]!),
};

export function readMarkup(text: string, codes: ReadonlySet<string>): {root: Element; fields: Field[]} {
	const root: Element = {name: '', attributes: '', children: []};
	const open = [root];
	const fields: Field[] = [];
	const fieldAt = (from: number, written: string): Field => {
		const start = from + written.search(/\S/);
		return {pieces: [{start, end: start + written.trim().length}], role: 'text'};
	};
	for (const {0: token, 1: comment, 2: slash, 3: name, 4: attributes, index} of text.matchAll(TOKEN)) {
		const current = open.at(-1)!;
		if (comment?.trim()) {
			fields.push(fieldAt(index + '<!--'.length, comment));
		} else if (slash) {
			open.length = open.findLastIndex((element) => element.name === name);
		} else if (name) {
			if (current.leaf && current !== root) open.pop();
			const element: Element = {name, attributes, children: []};
			open.at(-1)!.children.push(element);
			if (!attributes.endsWith('/')) open.push(element);
		} else if (!token.startsWith('<') && token.trim()) {
			current.leaf = fieldAt(index, token);
			if (!codes.has(current.name)) fields.push(current.leaf);
		}
	}
	return {root, fields};
}

export function childrenAt(element: Element | undefined, ...path: string[]): Element[] {
	return path.reduce<Element[]>(
		(parents, name) => parents.flatMap(({children}) => children.filter((child) => child.name === name)),
		element ? [element] : [],
	);
}

export function leavesOf(element: Element, name?: string): Field[] {
	const own = element.leaf && (!name || element.name === name) ? [element.leaf] : [];
	return [...own, ...element.children.flatMap((child) => leavesOf(child, name))];
}
