const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);

function ancestor(node, matches) {
  let at = node.parent;
  while (at && !matches(at)) at = at.parent;
  return at ?? null;
}
const enclosingFunction = (node) => ancestor(node, ({type}) => FUNCTIONS.has(type));

function variableOf(scope, name) {
  for (let at = scope; at; at = at.upper) {
    const variable = at.set.get(name);
    if (variable) return variable;
  }
  return null;
}

/** Whether `variable` is assigned the resolver of a promise: `new Promise((resolve) => (answer = resolve))`. */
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

const releaseInFinally = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      finally:
        'Release `{{name}}` in a `finally` around this, so a failed assertion does not leave the reply hanging.',
    },
  },
  create(context) {
    const {sourceCode} = context;
    return {
      ':matches(ExpressionStatement, ExpressionStatement > AwaitExpression) > CallExpression[callee.type="Identifier"]'(
        node,
      ) {
        const {name} = node.callee;
        const variable = variableOf(sourceCode.getScope(node), name);
        if (!variable || !(name.startsWith('release') || isResolver(variable))) return;
        const owner = enclosingFunction(node);
        // Called from a callback, it signals that something happened; nothing waits on the test's own steps.
        if (variable.defs.some((def) => enclosingFunction(def.name) !== owner)) return;
        const released = variable.references.some(({identifier}) => {
          if (
            identifier.parent.type !== 'CallExpression' ||
            identifier.parent.callee !== identifier
          )
            return false;
          const finalizer = ancestor(
            identifier,
            (at) => at.parent?.type === 'TryStatement' && at.parent.finalizer === at,
          );
          return (
            finalizer !== null &&
            enclosingFunction(finalizer) === owner &&
            ancestor(node, (at) => at === finalizer.parent) !== null
          );
        });
        if (!released) context.report({node, messageId: 'finally', data: {name}});
      },
    };
  },
};

export default {rules: {'release-in-finally': releaseInFinally}};
