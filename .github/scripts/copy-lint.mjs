/**
 * The copy checks both apps run (`docs/wording.md`).
 *
 * - copy/text: an ESLint rule over string literals, template literals and JSX text, so comments and
 *   identifiers never match. It refuses curly quotes, "..." in place of "…", "Please try again",
 *   "Unable to", and each avoided word in `TERMS`. A newly settled name goes here and in that file or
 *   `GLOSSARY.md` together.
 * - Run directly with file paths, it applies the same checks to whole files, such as the email
 *   templates no lint reads: `node .github/scripts/copy-lint.mjs <file>…`.
 *
 * Plain ESM with no dependencies: the web config imports it through `apps/web/eslint-rules/copy.js`
 * and the API config requires it. It lives under `.github/scripts/` so that a change to it runs both
 * apps' checks in CI.
 */

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Each entry: what to refuse in UI text, and the word to use instead. */
const TERMS = [
  { avoid: /\bsynchroni[sz]/i, use: "sync" },
  { avoid: /\bre-?authori[sz]/i, use: "reconnect" },
  { avoid: /\bsign(?:ed|ing)?[- ](?:in|out)\b/i, use: "log in or log out" },
  { avoid: /\brate limit exceeded\b/i, use: "Too many requests" },
  { avoid: /\bmoney movements?\b/i, use: "internal movement" },
  { avoid: /\bcurrency for totals\b/i, use: "main currency" },
  { avoid: /\bbase[- ]currency\b/i, use: "main currency" },
  { avoid: /\btwo-step login\b/i, use: "two-factor authentication" },
  {
    avoid: /\b(?:disconnect retr(?:y|ies)|pending close|revocation jobs?)\b/i,
    use: "pending provider delete",
  },
  { avoid: /\bpick\b/i, use: "choose" },
  { avoid: /\bnot categori[sz]ed\b/i, use: "uncategorized" },
  { avoid: /\bneeds? a look\b/i, use: "possible duplicates" },
  {
    avoid: /\b(?:billing cycle|financial month|pay period)s?\b/i,
    use: "month start day",
  },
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
const THREE_DOTS = /(?<!\(:)\.\.\./;
const PLEASE_RETRY = /\bplease,? try again\b/i;
const UNABLE = /\bunable to\b/i;

function copyProblems(value) {
  const problems = [];
  if (CURLY.test(value)) problems.push({ messageId: "curly" });
  if (THREE_DOTS.test(value)) problems.push({ messageId: "ellipsis" });
  if (PLEASE_RETRY.test(value)) problems.push({ messageId: "please" });
  if (UNABLE.test(value)) problems.push({ messageId: "unable" });
  for (const { avoid, use } of TERMS) {
    const found = value.match(avoid);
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
        'UI text uses straight quotes, "…" and one name per term (docs/wording.md).',
    },
    schema: [],
    messages: {
      curly: "Use straight quotes and apostrophes in UI text.",
      ellipsis: 'Use "…" (one character) instead of "...".',
      please: 'Retry copy says "Try again", without "Please".',
      unable: 'A failure reads "Couldn\'t …", not "Unable to".',
      term: '"{{found}}": the UI calls this "{{use}}" (docs/wording.md).',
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

export function checkFiles(paths) {
  return paths.flatMap((file) =>
    copyProblems(readFileSync(file, "utf8")).map(({ messageId, data = {} }) => {
      const message = text.meta.messages[messageId].replace(
        /\{\{(\w+)\}\}/g,
        (_, key) => data[key],
      );
      return `${file}: ${message}`;
    }),
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const problems = checkFiles(process.argv.slice(2));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
