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
				"Nest's `forwardRef` hides a circular dependency; move the shared dependency into a leaf module (as `BankingAuthorizationStateModule` does) and delegate to the owning service instead of copying its logic.",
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

module.exports = {
	rules: {
		'disable-reason': disableReason,
		'module-boundaries': moduleBoundaries,
		'service-errors': serviceErrors,
		'positional-doubles': positionalDoubles,
		'forward-ref': forwardRef,
		'test-titles': testTitles,
	},
};
