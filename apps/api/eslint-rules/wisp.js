const path = require('node:path');

// ESLint: a later config block replaces a rule's options, never merges them.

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

// ESLint: a disable comment hides the reports it covers, so a blanket `/* eslint-disable */` hides its own missing reason.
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
		'A service throws a typed error (`errors/`) or a `WispError`, never a bare `Error`.',
});

const HTTP_EXCEPTION = `Outside controllers, guards and pipes, a refusal is a WispError with a contract error code (WispError.family builds it), which the global exception filter turns into the one error body; an error class whose message can reach a client extends WispError (apps/api/docs/errors.md, "Throwing a refusal").`;
const httpExceptions = {
	meta: {
		type: 'problem',
		docs: {description: 'Services throw Wisp errors, not HTTP exceptions.'},
		schema: [],
		messages: {httpException: HTTP_EXCEPTION},
	},
	create(context) {
		const exceptions = new Set();
		function check(node, name) {
			if (name?.type === 'Identifier' && exceptions.has(name.name))
				context.report({node, messageId: 'httpException'});
		}
		return {
			"ImportDeclaration[source.value='@nestjs/common'] ImportSpecifier[imported.name=/Exception$/]"(node) {
				exceptions.add(node.local.name);
			},
			NewExpression: (node) => check(node, node.callee),
			'ClassDeclaration, ClassExpression': (node) => check(node, node.superClass),
		};
	},
};

const REQUEST_LIMIT = `A request limit is a named @Throttle window. sliding-window-limiter.ts is only for what a window can't do, in a file eslint.config.js allows (apps/api/docs/request-limits.md, "Which limiter").`;
const SKIPPED_LIMIT = `Every route is limited: raise a limit with @Throttle and a number that fits the route, never skip it (apps/api/docs/request-limits.md, "A route's own limit").`;
const requestLimits = restrictedSyntax('Request limits are throttler windows, and no route skips them.', {
	"ImportSpecifier[imported.name='SlidingWindowLimiter']": REQUEST_LIMIT,
	"ImportSpecifier[imported.name='SkipThrottle']": SKIPPED_LIMIT,
});

const DEMO_RULES = 'apps/api/docs/demo-accounts.md, "What a demo may do"';
const demoGates = restrictedSyntax('Every AI call and every email passes the check that refuses a demo.', {
	"NewExpression[callee.name='Anthropic']": `Call the AI through ClaudeCalls, which refuses a demo (${DEMO_RULES}).`,
	"ImportSpecifier[imported.name='MailerService']": `Send email through EmailService, which refuses a demo (${DEMO_RULES}).`,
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

const ROW_RULES = 'apps/api/docs/totals-and-reports.md, "Totals and financial events"';
const OWNER = 'bank-transaction-row-rules.ts';
const PENDING = `A pending row is defined once: isPendingStatus, sqlPending or notPendingCriteria (${OWNER}; ${ROW_RULES}).`;
const HIDDEN = `A hidden account is defined once: sqlHiddenAccount (${OWNER}; ${ROW_RULES}).`;
const INTERNAL = `An internal movement is defined once: isInternalMovement, isFinancialEvent, sqlInternalMovement, sqlFinancialEvent or noFinancialEventCriteria (${OWNER}; ${ROW_RULES}).`;
const INTERNAL_SQL = `"?financialEventType"?\\s+IS\\s+(NOT\\s+)?NULL|"?ownTransferEvidence"?\\s+IS\\s+NULL|'CURRENCY_EXCHANGE'`;
const CRITERIA_CALL =
	'CallExpression[callee.property.name=/^(update|delete|softDelete|restore|findBy|findOneBy|findOneByOrFail|findAndCountBy|countBy|existsBy)$/]';
const QUERY_WHERE = 'CallExpression[callee.property.name=/^(where|andWhere|orWhere)$/] > *.arguments';
const criteriaKey = (pattern) =>
	`:matches(Property[key.name='where'], ${CRITERIA_CALL} > :matches(ObjectExpression, ArrayExpression).arguments:first-child, ${QUERY_WHERE}) Property[key.name=${pattern}]`;
const rowRules = restrictedSyntax('Report row rules are read from their owner.', {
	'Literal[value=/\\bPDNG\\b/i]': PENDING,
	'TemplateElement[value.raw=/\\bPDNG\\b/i]': PENDING,
	[criteriaKey("'transactionStatus'")]: PENDING,
	':not(TSLiteralType) > Literal[value=/\\bisHidden\\b/]': HIDDEN,
	'TemplateElement[value.raw=/\\bisHidden\\b/]': HIDDEN,
	":not(Property) > MemberExpression[property.name='isHidden']": HIDDEN,
	[criteriaKey("'isHidden'")]: HIDDEN,
	[`Literal[value=/${INTERNAL_SQL}/i]`]: INTERNAL,
	[`TemplateElement[value.raw=/${INTERNAL_SQL}/i]`]: INTERNAL,
	"Literal[value='CURRENCY_EXCHANGE']": INTERNAL,
	[criteriaKey('/^(financialEventType|ownTransferEvidence)$/')]: INTERNAL,
});

const ACCOUNT_BANK = `An account's bank comes from accountBank or sqlAccountBankColumns (bank-identity.ts; apps/api/docs/bank-connections.md, "An account's bank"): an imported account's connection is "Imported files".`;
const accountBank = restrictedSyntax("An account's bank is read from its owner.", {
	"MemberExpression[property.name='aspspName']": ACCOUNT_BANK,
	"ObjectPattern > Property[key.name='aspspName']": ACCOUNT_BANK,
	':not(TSLiteralType) > Literal[value=/\\baspspName\\b/]': ACCOUNT_BANK,
	'TemplateElement[value.raw=/\\baspspName\\b/]': ACCOUNT_BANK,
	"CallExpression[callee.name='bankNameSpelling']": ACCOUNT_BANK,
});

const RAW_SQL = `Plain reads and writes go through a repository or the query builder. Raw SQL is only for a Postgres feature, in a file eslint.config.js allows, read through rawQuery (src/app/core/database/raw-query.ts; apps/api/AGENTS.md, "Code rules").`;
const rawSql = restrictedSyntax('Raw SQL stays in the files that need a Postgres feature.', {
	"CallExpression[callee.property.name='query']": RAW_SQL,
	"CallExpression[callee.name='rawQuery']": RAW_SQL,
});

const OWNER_JOIN = `An account-owned query checks its owner through createOwnerScopedQuery, ownedBankAccountSql, ownedTransactionSql or ownedImportSql (apps/api/AGENTS.md, "Code rules").`;
const CONNECTION_QUALIFIERS = ['\\w*[cC]onnection', 'bank_connections'];
const CONNECTION_ALIAS = /"?bank_connections"?\s+(?:AS\s+)?"?([A-Za-z_]\w*)"?/gi;
const UNALIASED_OWNER = /bank_connections"?\s+WHERE\b[^)]*"accountId"\s*=/;
const INTERPOLATION = '$0';

function ownerColumns(text) {
	const aliases = [...text.matchAll(CONNECTION_ALIAS)].map(([, alias]) => alias);
	const qualifier = `(?<!\\w)"?(${[...CONNECTION_QUALIFIERS, ...aliases].join('|')})"?\\."?accountId"?`;
	const comparison = new RegExp(`${qualifier}\\s*(?:=|IN\\b)|=\\s*${qualifier}`, 'g');
	return [...text.matchAll(comparison)].map((match) => match[1] ?? match[2]);
}

function builderRootAlias(node) {
	const call = node.parent;
	if (call?.type !== 'CallExpression' || !call.arguments.includes(node)) return null;
	let link = call.callee;
	while (link?.type === 'MemberExpression' && link.object.type === 'CallExpression') {
		const inner = link.object;
		if (inner.callee.type === 'MemberExpression' && inner.callee.property.name === 'createQueryBuilder') {
			const alias = inner.arguments.find((argument) => argument.type === 'Literal');
			return alias?.value ?? null;
		}
		link = inner.callee;
	}
	return null;
}

const ownerJoin = {
	meta: {
		type: 'problem',
		docs: {description: 'Owner checks go through the owner helpers.'},
		schema: [],
		messages: {ownerJoin: OWNER_JOIN},
	},
	create(context) {
		function check(node, text) {
			const root = builderRootAlias(node);
			const handWritten = ownerColumns(text).some((qualifier) => qualifier !== root);
			if (handWritten || UNALIASED_OWNER.test(text)) context.report({node, messageId: 'ownerJoin'});
		}
		return {
			Literal(node) {
				if (typeof node.value === 'string') check(node, node.value);
			},
			TemplateLiteral(node) {
				check(node, node.quasis.map((quasi) => quasi.value.raw).join(INTERPOLATION));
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
const CHANGE_TITLE =
	'Name the test for what the software does now; a leading `still`, `no longer` and `instead of` describe a change (AGENTS.md, Writing tests).';
const CHANGE_WORDS = '\\b(no longer|instead of)\\b';
const testTitles = restrictedSyntax('Test titles state current behavior.', {
	[`${TEST_CALL} > Literal.arguments:first-child[value=/^still |${CHANGE_WORDS}/i]`]: CHANGE_TITLE,
	[`${TEST_CALL} > TemplateLiteral.arguments:first-child > TemplateElement:first-child[value.raw=/^still /i]`]:
		CHANGE_TITLE,
	[`${TEST_CALL} > TemplateLiteral.arguments:first-child > TemplateElement[value.raw=/${CHANGE_WORDS}/i]`]:
		CHANGE_TITLE,
});

const spySeams = {
	meta: {
		type: 'problem',
		docs: {description: 'A test spies only on outside providers, clocks, fault seams and loggers.'},
		schema: [
			{
				type: 'object',
				properties: {allow: {type: 'array', items: {type: 'string'}}},
				required: ['allow'],
				additionalProperties: false,
			},
		],
		messages: {
			seam: 'Assert what `{{target}}` causes (a reply, a stored row, a queued job, an email) instead of spying on it. Spies are for the seams eslint.config.js lists in SPY_SEAMS (apps/api/docs/e2e-and-seeding.md, "Test lint").',
		},
	},
	create(context) {
		const services = context.sourceCode.parserServices;
		const allowed = new Set(context.options[0].allow);
		return {
			"CallExpression[callee.object.name='jest'][callee.property.name='spyOn']"(node) {
				const [target, method] = node.arguments;
				const symbol = services.getTypeAtLocation(target).getSymbol()?.getName() ?? 'an untyped value';
				const owner = path.basename(symbol.replaceAll('"', ''));
				const spied = `${owner}.${method?.type === 'Literal' ? method.value : '<computed>'}`;
				if (!allowed.has(owner) && !allowed.has(spied))
					context.report({node: target, messageId: 'seam', data: {target: spied}});
			},
		};
	},
};

module.exports = {
	rules: {
		'disable-reason': disableReason,
		'module-boundaries': moduleBoundaries,
		'service-errors': serviceErrors,
		'http-exceptions': httpExceptions,
		'request-limits': requestLimits,
		'demo-gates': demoGates,
		'positional-doubles': positionalDoubles,
		'forward-ref': forwardRef,
		'test-titles': testTitles,
		'spy-seams': spySeams,
		'row-rules': rowRules,
		'account-bank': accountBank,
		'raw-sql': rawSql,
		'owner-join': ownerJoin,
	},
};
