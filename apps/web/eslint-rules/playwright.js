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
        // Called from a callback, it signals that something happened; nothing waits on the test's own steps.
        if (variable.defs.some((def) => enclosingFunction(def.name) !== owner)) return;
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
      if (node?.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return false;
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

export default {
  rules: {'release-in-finally': releaseInFinally, 'count-after-toasts': countAfterToasts},
};
