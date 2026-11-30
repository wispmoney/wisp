/**
 * The copy lint rule both apps run (`apps/web/docs/frontend-conventions.md`, Copy). It reads string
 * literals, template literals and JSX text, so comments and identifiers never match.
 *
 * - copy/text: straight quotes, "…" rather than "...", retry copy without "Please", and the one name
 *   each term in `TERMS` has in the UI. A new term goes here and in the root `GLOSSARY.md`.
 *
 * Plain ESM with no dependencies: the web config imports it through `apps/web/eslint-rules/copy.js`
 * and the API config requires it. It lives under `.github/scripts/` so that a change to it runs both
 * apps' checks in CI.
 */

/** Each entry: what to refuse in UI text, and the word to use instead. */
export const TERMS = [
  { avoid: /\bsynchroni[sz]/i, use: "sync" },
  { avoid: /\bre-?authori[sz]/i, use: "reconnect" },
  { avoid: /\bsign(?:ed|ing)?[- ](?:in|out)\b/i, use: "log in or log out" },
  { avoid: /\brate limit exceeded\b/i, use: "Too many requests" },
];

// JSX attributes whose value is an id, a key or a class, never text a person reads.
const NON_TEXT_ATTRIBUTE =
  /^(?:id|key|className|htmlFor|href|to|name|type|role|data-.*|aria-(?:controls|labelledby|describedby|owns))$/;

/** Whether a string node holds code-only text: an attribute id or a developer error. */
function isCodeOnly(node) {
  const parent = node.parent;
  if (parent?.type === "JSXAttribute")
    return NON_TEXT_ATTRIBUTE.test(String(parent.name.name));
  return (
    parent?.type === "NewExpression" &&
    parent.callee.type === "Identifier" &&
    parent.callee.name === "Error"
  );
}

const CURLY = /[‘’“”]/;
// TypeORM spreads a list parameter as `(:...name)`; that is query text, not an ellipsis.
const THREE_DOTS = /(?<!:)\.\.\./;
const PLEASE_RETRY = /\bplease,? try again\b/i;

/** Every problem in one piece of UI text, as rule message ids with their data. */
export function copyProblems(text) {
  const problems = [];
  if (CURLY.test(text)) problems.push({ messageId: "curly" });
  if (THREE_DOTS.test(text)) problems.push({ messageId: "ellipsis" });
  if (PLEASE_RETRY.test(text)) problems.push({ messageId: "please" });
  for (const { avoid, use } of TERMS) {
    const found = text.match(avoid);
    if (found)
      problems.push({ messageId: "term", data: { found: found[0], use } });
  }
  return problems;
}

/** @type {import('eslint').Rule.RuleModule} */
const text = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        'UI text uses straight quotes, "…" and one name per term (frontend-conventions.md, Copy).',
    },
    schema: [],
    messages: {
      curly: "Use straight quotes and apostrophes in UI text.",
      ellipsis: 'Use "…" (one character) instead of "...".',
      please: 'Retry copy says "Try again", without "Please".',
      term: '"{{found}}": the UI calls this "{{use}}" (frontend-conventions.md, Copy).',
    },
  },
  create(context) {
    function check(node, value) {
      for (const problem of copyProblems(value))
        context.report({ node, ...problem });
    }

    return {
      Literal(node) {
        if (typeof node.value !== "string") return;
        const parent = node.parent;
        if (
          parent?.type === "ImportDeclaration" ||
          parent?.type?.startsWith("Export")
        )
          return;
        if (isCodeOnly(node)) return;
        check(node, node.value);
      },
      TemplateElement(node) {
        if (isCodeOnly(node.parent)) return;
        check(node, node.value.cooked ?? node.value.raw);
      },
      JSXText(node) {
        check(node, node.value);
      },
    };
  },
};

export default { rules: { text } };
