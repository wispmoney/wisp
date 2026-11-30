const path = require('node:path');

// Each restriction is its own rule: ESLint lets a later config block replace a rule's options, never merge them.

const API_DIR = path.join(__dirname, '..');
const MODULES_DIR = path.join(API_DIR, 'src', 'app', 'modules');

function restrictedSyntax(description, selectors) {
	return {
		meta: {type: 'problem', docs: {description}, schema: []},
		create(context) {
			return Object.fromEntries(
				Object.entries(selectors).map(([selector, message]) => [
					selector,
					(node) => context.report({node, message}),
				]),
			);
		},
	};
}

function sqlTextVisitors(check) {
	return {
		Literal(node) {
			if (typeof node.value === 'string') check(node, node.value);
		},
		TemplateLiteral(node) {
			check(node, node.quasis.map((quasi) => quasi.value.raw).join('${}'));
		},
	};
}

const disableReason = {
	meta: {
		type: 'problem',
		docs: {description: 'An eslint-disable comment says why.'},
		schema: [],
		messages: {reason: 'Say why after ` -- `: `// eslint-disable-next-line <rule> -- <why>`.'},
	},
	create(context) {
		return {
			Program() {
				for (const comment of context.sourceCode.getAllComments()) {
					const text = comment.value.trim();
					if (!/^eslint-disable(?:-next-line|-line)?(?:\s|$)/.test(text)) continue;
					if (!/\s-{2,}\s/.test(text)) context.report({loc: comment.loc, messageId: 'reason'});
				}
			},
		};
	},
};

function moduleOf(file) {
	const relative = path.relative(MODULES_DIR, file);
	if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
	return relative.split(path.sep)[0];
}

const moduleBoundaries = {
	meta: {
		type: 'problem',
		docs: {description: 'Another module is reached through its `@modules/` alias, not a relative path.'},
		schema: [
			{
				type: 'object',
				properties: {allow: {type: 'array', items: {type: 'string'}}},
				additionalProperties: false,
			},
		],
		messages: {
			alias: 'Import another module through `@modules/{{module}}/...`, not a relative path.',
		},
	},
	create(context) {
		const fileModule = moduleOf(context.filename);
		const allowed = new Set((context.options[0]?.allow ?? []).map((target) => path.join(API_DIR, target)));
		function check(source) {
			if (source?.type !== 'Literal' || typeof source.value !== 'string' || !source.value.startsWith('.')) return;
			const resolved = path.resolve(path.dirname(context.filename), source.value);
			const target = moduleOf(resolved);
			if (target && target !== fileModule && !allowed.has(resolved))
				context.report({node: source, messageId: 'alias', data: {module: target}});
		}
		return {
			ImportDeclaration: (node) => check(node.source),
			ExportNamedDeclaration: (node) => check(node.source),
			ExportAllDeclaration: (node) => check(node.source),
			ImportExpression: (node) => check(node.source),
			'CallExpression[callee.name="require"]': (node) => check(node.arguments[0]),
		};
	},
};

const serviceErrors = restrictedSyntax('A service throws typed errors.', {
	"ThrowStatement > :matches(NewExpression, CallExpression)[callee.name='Error']":
		'A service throws a typed error (`errors/`) or an HTTP exception, never a bare `Error`.',
});

const positionalDoubles = restrictedSyntax('Test doubles are passed by name.', {
	":matches(NewExpression, CallExpression) > TSAsExpression[expression.type='ObjectExpression'][expression.properties.length=0][typeAnnotation.type='TSNeverKeyword']":
		'`{} as never` as an argument hides which dependency it stands for; build the service through a named-dependency builder (`buildService({queue})`) that fills in the rest.',
});

const forwardRef = {
	meta: {
		type: 'problem',
		docs: {description: 'Modules do not depend on each other circularly.'},
		schema: [],
		messages: {
			forwardRef:
				"Nest's `forwardRef` hides a circular dependency; move the shared part into its own provider or module.",
		},
	},
	create(context) {
		const namespaces = new Set();
		return {
			"ImportDeclaration[source.value='@nestjs/common'] ImportSpecifier[imported.name='forwardRef']"(node) {
				context.report({node, messageId: 'forwardRef'});
			},
			"ImportDeclaration[source.value='@nestjs/common'] ImportNamespaceSpecifier"(node) {
				namespaces.add(node.local.name);
			},
			"MemberExpression[object.type='Identifier'][property.name='forwardRef']"(node) {
				if (namespaces.has(node.object.name)) context.report({node, messageId: 'forwardRef'});
			},
		};
	},
};

const TEST_FUNCTION = /^(it|test|describe)$/;
const TEST_CALL = `:matches(${[
	`CallExpression[callee.name=${TEST_FUNCTION}]`,
	`CallExpression[callee.object.name=${TEST_FUNCTION}]`,
	`CallExpression[callee.callee.object.name=${TEST_FUNCTION}]`,
	`CallExpression[callee.tag.object.name=${TEST_FUNCTION}]`,
].join(', ')})`;
const STILL = 'Name the test for what the software does now; `still …` describes a change (AGENTS.md, Writing tests).';
const testTitles = restrictedSyntax('Test titles state current behavior.', {
	[`${TEST_CALL} > Literal.arguments:first-child[value=/^still /i]`]: STILL,
	[`${TEST_CALL} > TemplateLiteral.arguments:first-child > TemplateElement:first-child[value.raw=/^still /i]`]: STILL,
});

function writtenArgument(call) {
	if (call.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') return null;
	const args = call.arguments;
	switch (call.callee.property.name) {
		// One-argument builder calls; `Map.set(key, value)` has two.
		case 'set':
		case 'values':
		case 'orUpdate':
			return args.length === 1 ? [args[0]] : null;
		// `repository.update(where, values)` and `manager.update(Entity, where, values)`: the values come last.
		case 'update':
			return args.length >= 2 ? [args.at(-1)] : null;
		case 'insert':
		case 'save':
		case 'upsert':
		case 'create':
		case 'merge':
		case 'preload':
			return args;
		default:
			return null;
	}
}

function singleWriter(description, {entity, fields, owner}) {
	const column = `(?<![\\w"])"?(${fields.join('|')})"?(?![\\w"])`;
	const sqlAssignment = new RegExp(`(?:\\bSET\\s+|,\\s*)${column}\\s*=(?!=)`, 'i');
	const sqlInsertColumns = /\bINSERT\s+INTO\s+[\w."]+\s*(?:AS\s+\w+\s*)?\(([^)]*)\)/gi;
	const insertedColumn = new RegExp(column, 'i');
	return {
		meta: {
			type: 'problem',
			docs: {description},
			schema: [],
			messages: {owner: `Only ${owner} writes \`{{field}}\`; build the write there.`},
		},
		create(context) {
			const services = context.sourceCode.parserServices;
			const report = (node, field) => context.report({node, messageId: 'owner', data: {field}});
			const fieldName = (key) => (key.type === 'Identifier' ? key.name : key.value);
			const isEntity = (node) => {
				const type = services.getTypeAtLocation(node);
				return (type.isUnion() ? type.types : [type]).some((part) => part.getSymbol()?.getName() === entity);
			};
			const isWrittenArgument = (node) => writtenArgument(node.parent)?.includes(node) ?? false;
			const passedToWrite = (variable) =>
				variable.references.some((reference) => isWrittenArgument(reference.identifier));
			function isWritten(object) {
				const holder = object.parent.type === 'ArrayExpression' ? object.parent : object;
				if (isWrittenArgument(holder)) return true;
				if (holder.parent.type !== 'VariableDeclarator' || holder.parent.init !== holder) return false;
				return context.sourceCode.getDeclaredVariables(holder.parent).some(passedToWrite);
			}
			function isPassedToWrite(identifier) {
				for (let scope = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
					const variable = scope.set.get(identifier.name);
					if (variable) return passedToWrite(variable);
				}
				return false;
			}
			function checkSql(node, text) {
				const columns = [...text.matchAll(sqlInsertColumns)].map((insert) => insert[1].match(insertedColumn));
				const match = text.match(sqlAssignment) ?? columns.find(Boolean);
				if (match) report(node, match[1]);
			}
			return {
				ObjectExpression(node) {
					if (!isWritten(node)) return;
					for (const property of node.properties) {
						if (property.type !== 'Property' || property.computed) continue;
						if (fields.includes(fieldName(property.key))) report(property, fieldName(property.key));
					}
				},
				'AssignmentExpression > MemberExpression.left'(node) {
					if (node.computed || !fields.includes(node.property.name)) return;
					if (isEntity(node.object) || (node.object.type === 'Identifier' && isPassedToWrite(node.object)))
						report(node, node.property.name);
				},
				...sqlTextVisitors(checkSql),
			};
		},
	};
}

const categoryFields = singleWriter('Category, provenance and status fields have one writer.', {
	entity: 'BankTransaction',
	fields: [
		'category',
		'categoryStatus',
		'categorySource',
		'categoryConfidence',
		'categoryAppliedInputHash',
		'categoryProvider',
		'categoryModel',
		'categoryPromptVersion',
		'categorySearchTrace',
		'categoryUpdatedAt',
		'categoryLastError',
	],
	owner: '`categorization/category-fields.ts`',
});

const baseCurrency = singleWriter('The reporting currency has one writer.', {
	entity: 'Account',
	fields: ['baseCurrency'],
	owner: '`ReportingCurrencyService`',
});

const convertedAmounts = singleWriter('Converted amounts have one writer.', {
	entity: 'BankTransaction',
	fields: ['amountInBaseCurrency', 'baseAmountMethod', 'baseAmountRateDate'],
	owner: '`converted-amounts.ts`',
});

// A NULL status fails every `<>`, `!=` and `NOT IN` comparison, so the row drops out of the result.
const EXCLUSION = /<>|!=|\bNOT\s+IN\b/gi;
const PENDING_OPERAND = /^\s*\(?\s*'PDNG'/i;
const CLAUSE_START = /\b(?:AND|OR|WHERE|ON|WHEN)\b/gi;
// Only an empty fallback is known to differ from every excluded status; another one (`'PDNG'`, a parameter, a
// column) can turn a NULL status into an excluded one.
const NULL_SAFE = /\bCOALESCE\s*\(.*,\s*''(?:::\w+)?\s*\)/is;
const OPERAND_COLUMN = /^\s*(?:(?:AND|OR|WHERE|ON|WHEN)\b)?[\s(]*([\s\S]*?)\s*$/i;
const RIGHT_OPERAND = String.raw`(?:'[^']*'|\([^)]*\)|[\w.:$"]+)`;

// `column <> 'PDNG' OR column IS NULL`, in either order, keeps the NULL rows the comparison drops.
function keepsNull(column, before, after) {
	const name = column.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return (
		new RegExp(String.raw`^\s*${RIGHT_OPERAND}\s+OR\s+${name}\s+IS\s+NULL\b`, 'i').test(after) ||
		new RegExp(String.raw`(?<![\w."])${name}\s+IS\s+NULL\s+OR[\s(]*${name}\s*$`, 'i').test(before)
	);
}

const pendingStatus = {
	meta: {
		type: 'problem',
		docs: {description: 'SQL that leaves out pending rows keeps rows whose status is NULL.'},
		schema: [],
		messages: {
			nullSafe:
				"`<>`, `!=` and `NOT IN` on the status also drop rows whose status is NULL: use `IS DISTINCT FROM` or wrap the column in `COALESCE(..., '')`.",
		},
	},
	create(context) {
		function check(node, text) {
			for (const match of text.matchAll(EXCLUSION)) {
				const before = text.slice(0, match.index);
				const starts = [...before.matchAll(CLAUSE_START)];
				const start = starts.length ? starts.at(-1).index : 0;
				const operand = before.slice(start);
				const after = text.slice(match.index + match[0].length);
				const status = PENDING_OPERAND.test(after) || /transactionStatus/i.test(operand);
				const column = operand.match(OPERAND_COLUMN)[1];
				const nullKept = NULL_SAFE.test(operand) || keepsNull(column, before, after);
				if (status && !nullKept) context.report({node, messageId: 'nullSafe'});
			}
		}
		return {
			...sqlTextVisitors(check),
			"CallExpression[callee.name='Not']"(node) {
				const [value] = node.arguments;
				const onStatus = node.parent.type === 'Property' && node.parent.key.name === 'transactionStatus';
				if (onStatus || (value?.type === 'Literal' && value.value === 'PDNG'))
					context.report({node, messageId: 'nullSafe'});
			},
		};
	},
};

module.exports = {
	rules: {
		'disable-reason': disableReason,
		'module-boundaries': moduleBoundaries,
		'service-errors': serviceErrors,
		'positional-doubles': positionalDoubles,
		'forward-ref': forwardRef,
		'test-titles': testTitles,
		'category-fields': categoryFields,
		'base-currency': baseCurrency,
		'converted-amounts': convertedAmounts,
		'pending-status': pendingStatus,
	},
};
