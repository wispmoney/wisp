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

export default {rules: {formatters}};
