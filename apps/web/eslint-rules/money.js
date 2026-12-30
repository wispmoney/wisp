const DOC = 'apps/web/docs/frontend-conventions.md, "Hidden amounts"';

const nameOf = ({computed, key}) => (computed ? undefined : (key.name ?? key.value));

/** @type {import('eslint').Rule.RuleModule} */
const formatters = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      formatter: `Write an amount with formatMoney, centsMoney, formatWholeMoney or signedAmount (src/utils/money.ts, src/utils/format-currency.ts): only they hide it when the person hides amounts (${DOC}).`,
    },
  },
  create: (context) => ({
    Property(node) {
      if (nameOf(node) === 'style' && node.value.value === 'currency')
        context.report({node, messageId: 'formatter'});
    },
    "CallExpression[callee.property.name='toFixed'][arguments.0.value=2]"(node) {
      context.report({node, messageId: 'formatter'});
    },
    "TemplateLiteral > CallExpression[callee.name='centsToDecimal'], JSXExpressionContainer > CallExpression[callee.name='centsToDecimal']"(
      node,
    ) {
      context.report({node, messageId: 'formatter'});
    },
  }),
};

const HIDES = new Set(['withoutIbans', 'withoutAccountNumbers']);
const PERSONAL_TEXT = new Set([
  'alias',
  'bankAccountAlias',
  'bankAccountDetails',
  'bankAccountName',
  'counterparty',
  'counterpartyName',
  'description',
  'details',
  'displayDescription',
  'example',
  'header',
  'label',
  'name',
  'previousName',
  'providerTransactionDescription',
  'referenceNumber',
  'remittanceInformation',
  'written',
]);

const CONTRACTS = /[\\/]contracts[\\/]/;

function contractOf(symbol) {
  const declared = symbol?.declarations?.find(
    (declaration) =>
      declaration.parent.members && CONTRACTS.test(declaration.getSourceFile().fileName),
  );
  let parent = declared?.parent;
  while (parent && !parent.name) parent = parent.parent;
  return parent?.name?.text;
}

function isShownOrReal(node) {
  let child = node;
  for (let parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (parent.type === 'CallExpression' && parent.arguments.includes(child))
      return HIDES.has(parent.callee.name) || parent.callee.name === 'realText';
    if (parent.type === 'BinaryExpression') return /^[!=]==?$/.test(parent.operator);
    if (parent.type === 'LogicalExpression' && parent.operator === '&&' && parent.left === child)
      return true;
    if (parent.type === 'ConditionalExpression' && parent.test === child) return true;
    if (
      ![
        'CallExpression',
        'ChainExpression',
        'ConditionalExpression',
        'LogicalExpression',
        'MemberExpression',
      ].includes(parent.type)
    )
      return false;
  }
  return false;
}

/** @type {import('eslint').Rule.RuleModule} */
const personalText = {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        additionalProperties: false,
        properties: {neverHoldsIban: {type: 'object', additionalProperties: {type: 'string'}}},
      },
    ],
    messages: {
      text: `{{contract}}.{{field}} can hold an account number. Show it with withoutIbans, or read it with realText for a key, a comparison, a search or a request (src/utils/account-numbers.ts, ${DOC}).`,
    },
  },
  create(context) {
    const {program, esTreeNodeToTSNodeMap} = context.sourceCode.parserServices;
    const checker = program.getTypeChecker();
    const exempt = context.options[0]?.neverHoldsIban ?? {};
    function check(node, field, symbol) {
      const contract = contractOf(symbol);
      if (contract && !Object.hasOwn(exempt, contract))
        context.report({node, messageId: 'text', data: {contract, field}});
    }
    return {
      'MemberExpression[computed=false]'(node) {
        const field = node.property.name;
        if (!PERSONAL_TEXT.has(field) || isShownOrReal(node)) return;
        check(
          node.property,
          field,
          checker.getSymbolAtLocation(esTreeNodeToTSNodeMap.get(node.property)),
        );
      },
      'ObjectPattern > Property[computed=false]'(node) {
        const field = nameOf(node);
        if (!PERSONAL_TEXT.has(field)) return;
        const type = checker.getTypeAtLocation(esTreeNodeToTSNodeMap.get(node.parent));
        check(node.key, field, type.getProperty(field));
      },
    };
  },
};

export default {rules: {formatters, 'personal-text': personalText}};
