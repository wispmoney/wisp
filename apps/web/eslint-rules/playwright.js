const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);
const CONDITIONS = new Set(['IfStatement', 'ConditionalExpression', 'LogicalExpression']);
const CALLED_ALONE = new Set([
  'ExpressionStatement',
  'AwaitExpression',
  'ConditionalExpression',
  'LogicalExpression',
]);

function ancestor(node, matches) {
  let at = node.parent;
  while (at && !matches(at)) at = at.parent;
  return at ?? null;
}
const enclosingFunction = (node) => ancestor(node, ({type}) => FUNCTIONS.has(type));

function variableOf(sourceCode, identifier) {
  for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name);
    if (variable) return variable;
  }
  return null;
}

const isResolver = (variable) =>
  variable.references.some(({writeExpr}) => {
    if (writeExpr?.type !== 'Identifier') return false;
    const executor = enclosingFunction(writeExpr);
    return (
      executor?.parent.type === 'NewExpression' &&
      executor.parent.callee.name === 'Promise' &&
      executor.params[0]?.name === writeExpr.name
    );
  });

const signalsFromCallback = (variable, owner) =>
  variable.defs.some((def) => enclosingFunction(def.name) !== owner);

const unwrapped = (node) => (node.type === 'TSNonNullExpression' ? node.expression : node);

const queueOf = (callee) =>
  callee.type === 'CallExpression' && callee.callee.property?.name === 'shift'
    ? callee.callee.object
    : null;

const releaseInFinally = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      finally:
        'Call `{{name}}` in a `finally` around this, so a failed assertion does not leave the reply hanging.',
    },
  },
  create(context) {
    const {sourceCode} = context;
    return {
      CallExpression(node) {
        let statement = node.parent;
        if (statement.type === 'ChainExpression') statement = statement.parent;
        if (!CALLED_ALONE.has(statement.type)) return;
        const callee = unwrapped(node.callee);
        const queue = queueOf(callee);
        const member = !queue && callee.type === 'MemberExpression';
        const root = queue ?? (member ? callee.object : callee);
        if (root.type !== 'Identifier') return;
        const variable = variableOf(sourceCode, root);
        if (!variable) return;
        const name = member ? callee.property.name : root.name;
        if (!queue && !name?.startsWith('release') && (member || !isResolver(variable))) return;
        const owner = enclosingFunction(node);
        if (signalsFromCallback(variable, owner)) return;
        const text = sourceCode.getText(callee);
        const released = variable.references.some(({identifier}) => {
          if (!queue) {
            const called = member ? identifier.parent : identifier;
            if (called.parent.callee !== called || sourceCode.getText(called) !== text)
              return false;
          }
          const finalizer = ancestor(
            identifier,
            (at) => at.parent?.type === 'TryStatement' && at.parent.finalizer === at,
          );
          return (
            finalizer !== null &&
            enclosingFunction(identifier) === owner &&
            ancestor(identifier, (at) => at === finalizer || CONDITIONS.has(at.type)) ===
              finalizer &&
            ancestor(node, (at) => at === finalizer.parent) !== null
          );
        });
        if (!released) context.report({node, messageId: 'finally', data: {name: text}});
      },
    };
  },
};

const TOASTS = '[data-sonner-toast]';
const TOAST_HELPER = 'toasts';

const countAfterToasts = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      count:
        'Use countAfterToasts (test/utils/toasts.ts): a retrying count can pass before another toast renders, or wait one out. To wait for a toast to leave, use toBeHidden.',
    },
  },
  create(context) {
    const {sourceCode} = context;
    function locatesToasts(node, seen = new Set()) {
      if (node?.type === 'Identifier') {
        const variable = variableOf(sourceCode, node);
        if (!variable || seen.has(variable)) return false;
        seen.add(variable);
        return variable.references.some(({writeExpr}) => locatesToasts(writeExpr, seen));
      }
      if (node?.type !== 'CallExpression') return false;
      if (node.callee.type === 'Identifier') return node.callee.name === TOAST_HELPER;
      if (node.callee.type !== 'MemberExpression') return false;
      const {property, object} = node.callee;
      return (
        (property.name === 'locator' && node.arguments[0]?.value === TOASTS) ||
        locatesToasts(object, seen) ||
        node.arguments.some((argument) => locatesToasts(argument, seen))
      );
    }
    return {
      "CallExpression[callee.property.name='toHaveCount'] > MemberExpression > CallExpression[callee.name='expect']"(
        node,
      ) {
        if (locatesToasts(node.arguments[0])) context.report({node, messageId: 'count'});
      },
    };
  },
};

const textOf = (node) => {
  if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : null;
  if (node.type === 'TemplateLiteral') return node.quasis.map(({value}) => value.cooked).join('');
  return null;
};

const testId = {
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: {
          reasons: {type: 'object', additionalProperties: {type: 'array', items: {type: 'string'}}},
        },
        required: ['reasons'],
        additionalProperties: false,
      },
    ],
    messages: {
      reason:
        'Find this by role, label or text, as people do. A test id is allowed only where it is listed under its reason in eslint.config.js: {{reasons}}.',
    },
  },
  create(context) {
    const {reasons} = context.options[0];
    const listed = new Set(Object.values(reasons).flat());
    const report = (node) =>
      context.report({node, messageId: 'reason', data: {reasons: Object.keys(reasons).join('; ')}});
    const checkText = (node) => {
      if (textOf(node)?.includes('data-testid')) report(node);
    };
    return {
      "CallExpression[callee.property.name='getByTestId']"(node) {
        if (!listed.has(node.arguments[0]?.value)) report(node);
      },
      Literal: checkText,
      TemplateLiteral: checkText,
    };
  },
};

const toastHelper = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {helper: 'Find toasts with toasts(page) (test/utils/toasts.ts).'},
  },
  create(context) {
    const check = (node) => {
      if (textOf(node) === TOASTS) context.report({node, messageId: 'helper'});
    };
    return {Literal: check, TemplateLiteral: check};
  },
};

const CONTRACTS = '@wisp/contracts';

function contractNames(program) {
  return new Set(
    program.body
      .filter((node) => node.type === 'ImportDeclaration' && node.source.value === CONTRACTS)
      .flatMap(({specifiers}) => specifiers.map(({local}) => local.name)),
  );
}

function localAliases(program) {
  return new Map(
    program.body
      .map((node) => (node.type === 'ExportNamedDeclaration' ? node.declaration : node))
      .filter((node) => node?.type === 'TSTypeAliasDeclaration')
      .map((node) => [node.id.name, node.typeAnnotation]),
  );
}

const typeParameterOf = (node, name) =>
  ancestor(node, (at) => at.typeParameters?.params.some((param) => param.name.name === name));

function namesContractType(type, call, known, seen = new Set()) {
  switch (type.type) {
    case 'TSNullKeyword':
      return true;
    case 'TSArrayType':
      return namesContractType(type.elementType, call, known, seen);
    case 'TSUnionType':
      return type.types.every((member) => namesContractType(member, call, known, seen));
    case 'TSTypeReference': {
      if (type.typeName.type !== 'Identifier') return false;
      const {name} = type.typeName;
      if (known.contracts.has(name) || typeParameterOf(call, name)) return true;
      const alias = known.aliases.get(name);
      if (!alias || seen.has(name)) return false;
      return namesContractType(alias, call, known, new Set([...seen, name]));
    }
    default:
      return false;
  }
}

const MOCK_HELPERS = 'test/utils/api-mocks.ts';

const sendsJson = (options) =>
  options?.type === 'ObjectExpression' &&
  options.properties.some(
    ({type, key, value}) =>
      type === 'Property' &&
      (key.name === 'json' || (key.name === 'contentType' && /json/i.test(textOf(value) ?? ''))),
  );

const typedMock = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      type: 'Name the response type from @wisp/contracts, as in mockApi<Account>(page, url, body) or fulfillJson<Account>(route, body), so the mock answers what the API answers.',
      contract:
        'Name the type the endpoint returns, imported from @wisp/contracts: a local shape or ReturnType<...> is checked against the test, not against what the API sends.',
      fulfill:
        'Send a JSON body through fulfillJson<Type>(route, body), or fulfillJson<Type>(route, body, response) to change a fetched reply (test/utils/api-mocks.ts), so its type comes from @wisp/contracts.',
    },
  },
  create(context) {
    let known;
    const helpers = context.filename.endsWith(MOCK_HELPERS);
    return {
      Program(program) {
        known = {contracts: contractNames(program), aliases: localAliases(program)};
      },
      'CallExpression[callee.name=/^(mockApi|fulfillJson)$/]'(node) {
        if (!node.typeArguments) context.report({node, messageId: 'type'});
        else if (!namesContractType(node.typeArguments.params[0], node, known))
          context.report({node: node.typeArguments, messageId: 'contract'});
      },
      "CallExpression[callee.property.name='fulfill']"(node) {
        if (!helpers && sendsJson(node.arguments[0])) context.report({node, messageId: 'fulfill'});
      },
    };
  },
};

const ROUTES = new Set(['route', 'routeFromHAR', 'routeWebSocket']);

const mockHelper = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      helper:
        'Mock through the helper named for the state it stands for (test/utils/api-mocks.ts, docs/e2e-helpers.md), such as errorReply, rateLimited, holdRequests or loseConnection: a spec never routes requests itself.',
    },
  },
  create(context) {
    if (!context.filename.endsWith('.spec.ts')) return {};
    return {
      'CallExpression > MemberExpression.callee'(node) {
        if (ROUTES.has(node.property.name)) context.report({node, messageId: 'helper'});
      },
    };
  },
};

const seededAccount = {
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: {emails: {type: 'array', items: {type: 'string'}}},
        required: ['emails'],
        additionalProperties: false,
      },
    ],
    messages: {
      seeded:
        'Sign in as a fresh account (freshAccount, unverifiedAccount, createVerifiedAccount in test/fixtures.ts): accounts the API seeds belong to the API tests and Lighthouse.',
    },
  },
  create(context) {
    const emails = new Set(context.options[0].emails.map((email) => email.toLowerCase()));
    const check = (node) => {
      if (emails.has(textOf(node)?.toLowerCase())) context.report({node, messageId: 'seeded'});
    };
    return {Literal: check, TemplateLiteral: check};
  },
};

const TEST_VARIANTS = new Set(['only', 'skip', 'fixme', 'fail']);
const isNamed = (node, name) => node.type === 'Identifier' && node.name === name;
const isTestCall = ({callee}) =>
  isNamed(callee, 'test') ||
  (callee.type === 'MemberExpression' &&
    isNamed(callee.object, 'test') &&
    TEST_VARIANTS.has(callee.property.name));
const isCheck = ({callee}) =>
  isNamed(callee, 'expect') ||
  (callee.type === 'MemberExpression' &&
    isNamed(callee.object, 'expect') &&
    ['soft', 'poll'].includes(callee.property.name));
const testBodyOf = (node) =>
  ancestor(
    node,
    (at) => FUNCTIONS.has(at.type) && at.parent?.type === 'CallExpression' && isTestCall(at.parent),
  );

const maxChecks = {
  meta: {
    type: 'suggestion',
    schema: {
      type: 'array',
      items: [
        {
          type: 'object',
          properties: {max: {type: 'integer', minimum: 1}},
          required: ['max'],
          additionalProperties: false,
        },
      ],
      minItems: 1,
    },
    messages: {
      tooMany:
        'This test makes more than {{max}} checks. Split it by flow: apps/web/docs/e2e-helpers.md, "Test length".',
    },
  },
  create(context) {
    const {max} = context.options[0];
    const counts = new Map();
    return {
      CallExpression(node) {
        const body = isCheck(node) && testBodyOf(node);
        if (!body) return;
        const count = (counts.get(body) ?? 0) + 1;
        counts.set(body, count);
        if (count === max + 1) context.report({node, messageId: 'tooMany', data: {max}});
      },
    };
  },
};

export const SEED_IMPORTS = {
  patterns: [
    {
      group: ['**/seed.constants', '**/seed-data/*'],
      message:
        'Sign in as a fresh account (freshAccount in test/fixtures.ts) and create its data with bankData: accounts the API seeds belong to the API tests and Lighthouse.',
    },
  ],
};

export const SPEC_LINES = {max: 800, skipBlankLines: false, skipComments: false};

export default {
  rules: {
    'release-in-finally': releaseInFinally,
    'count-after-toasts': countAfterToasts,
    'test-id': testId,
    'toast-helper': toastHelper,
    'typed-mock': typedMock,
    'mock-helper': mockHelper,
    'seeded-account': seededAccount,
    'max-checks': maxChecks,
  },
};
