const path = require('node:path');

/*
 * The API's own lint rules; `eslint.config.js` picks the files each one covers.
 *
 * - wisp/disable-reason: every `eslint-disable` comment says why after ` -- `.
 * - wisp/module-boundaries: code reaches another module through `@modules/<name>/...`, never a relative path.
 * - wisp/service-errors, wisp/positional-doubles, wisp/forward-ref, wisp/test-titles: banned syntax.
 * - wisp/category-fields, wisp/base-currency, wisp/converted-amounts: fields one module writes; the config ignores
 *   that module, so any other write of them is reported.
 * - wisp/pending-status: SQL that leaves out pending rows keeps rows whose status is NULL.
 *
 * Each restriction is its own rule so a file's config never replaces another's selectors.
 */

const MODULES_DIR = path.join(__dirname, '..', 'src', 'app', 'modules');

/** A rule that reports every node matching one of the selectors. */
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

// ESLint hides reports a disable comment covers, so a blanket `/* eslint-disable */` hides its own missing reason.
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
					const directive = comment.value.trim().match(/^eslint-disable(?:-next-line|-line)?(?:\s+(.*))?$/s);
					if (!directive) continue;
					const reason = (directive[1] ?? '').split(/\s--\s/)[1];
					if (!reason?.trim()) context.report({loc: comment.loc, messageId: 'reason'});
				}
			},
		};
	},
};

/** The module a path sits in (`banking` for `src/app/modules/banking/...`), or null outside the modules folder. */
function moduleOf(file) {
	const relative = path.relative(MODULES_DIR, file);
	if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
	return relative.split(path.sep)[0];
}

const moduleBoundaries = {
	meta: {
		type: 'problem',
		docs: {description: 'Another module is reached through its `@modules/` alias, not a relative path.'},
		schema: [],
		messages: {
			alias: 'Import another module through `@modules/{{module}}/...`, not a relative path.',
		},
	},
	create(context) {
		const fileModule = moduleOf(context.filename);
		function check(source) {
			if (source?.type !== 'Literal' || typeof source.value !== 'string' || !source.value.startsWith('.')) return;
			const target = moduleOf(path.resolve(path.dirname(context.filename), source.value));
			if (target && target !== fileModule)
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
		'`{} as never` as an argument hides which dependency it stands for; cast to the parameter type or build by name.',
});

const forwardRef = restrictedSyntax('Modules do not depend on each other circularly.', {
	"ImportDeclaration[source.value='@nestjs/common'] ImportSpecifier[imported.name='forwardRef']":
		"Nest's `forwardRef` hides a circular dependency; move the shared part into its own provider or module.",
});

const TEST_CALL =
	':matches(CallExpression[callee.name=/^(it|test)$/], CallExpression[callee.object.name=/^(it|test)$/])';
const STILL = 'Name the test for what the software does now; `still …` describes a change (AGENTS.md, Writing tests).';
const testTitles = restrictedSyntax('Test titles state current behavior.', {
	[`${TEST_CALL} > Literal.arguments:first-child[value=/^still /i]`]: STILL,
	[`${TEST_CALL} > TemplateLiteral.arguments:first-child > TemplateElement:first-child[value.raw=/^still /i]`]: STILL,
});

/** The arguments a TypeORM write call writes (`.set({...})`, `.update(Entity, where, {...})`, ...), or null for any other call. */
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

/**
 * A rule that reports writes of the given fields outside the module that owns them: a key of an object a TypeORM write
 * call writes (also inside an array, as `.values([...])` takes), an assignment to the field of an `entity`, or the
 * quoted column assigned in SQL (`SET "field" =`, `, "field" =`).
 */
function singleWriter(description, {entity, fields, owner}) {
	const sqlAssignment = new RegExp(`(?:\\bSET\\s+|,\\s*)"(${fields.join('|')})"\\s*=(?!=)`, 'i');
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
			function isWritten(object) {
				const holder = object.parent.type === 'ArrayExpression' ? object.parent : object;
				return writtenArgument(holder.parent)?.includes(holder) ?? false;
			}
			function checkSql(node, text) {
				const match = text.match(sqlAssignment);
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
					if (isEntity(node.object)) report(node, node.property.name);
				},
				Literal(node) {
					if (typeof node.value === 'string') checkSql(node, node.value);
				},
				TemplateLiteral(node) {
					checkSql(node, node.quasis.map((quasi) => quasi.value.raw).join('${}'));
				},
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

// A comparison that leaves out pending rows: `<> 'PDNG'`, `!= 'PDNG'` or `NOT IN ('PDNG', ...)`.
const PENDING_EXCLUSION = /(?:<>|!=)\s*'PDNG'|\bNOT\s+IN\s*\(\s*'PDNG'/gi;
// Where the operand of that comparison starts: after the last AND, OR, WHERE, ON or opening of the SQL.
const CLAUSE_START = /\b(?:AND|OR|WHERE|ON|WHEN)\b/gi;

const pendingStatus = {
	meta: {
		type: 'problem',
		docs: {description: 'SQL that leaves out pending rows keeps rows whose status is NULL.'},
		schema: [],
		messages: {
			nullSafe:
				"`<> 'PDNG'` also drops rows whose status is NULL: use `IS DISTINCT FROM 'PDNG'` or wrap the column in `COALESCE(..., '')`.",
		},
	},
	create(context) {
		function check(node, text) {
			for (const match of text.matchAll(PENDING_EXCLUSION)) {
				const before = text.slice(0, match.index);
				const starts = [...before.matchAll(CLAUSE_START)];
				const operand = before.slice(starts.length ? starts.at(-1).index : 0);
				if (!/\bCOALESCE\s*\(/i.test(operand)) context.report({node, messageId: 'nullSafe'});
			}
		}
		return {
			Literal(node) {
				if (typeof node.value === 'string') check(node, node.value);
			},
			TemplateLiteral(node) {
				check(node, node.quasis.map((quasi) => quasi.value.raw).join('${}'));
			},
			"CallExpression[callee.name='Not'] > Literal[value='PDNG']"(node) {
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
