import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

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
  { avoid: /\binsights\b/i, use: "Trends" },
  {
    avoid:
      /\b(?:cancell?ed subscription|canceled bill|terminated (?:bill|subscription))s?\b/i,
    use: "cancelled bill",
  },
];

const NON_TEXT_ATTRIBUTE =
  /^(?:id|key|className|htmlFor|href|to|name|type|role|data-.*|aria-(?:controls|labelledby|describedby|owns))$/;

const CODE_CONSTRUCTORS = ["Error", "RegExp"];
const CODE_FUNCTIONS = ["rawQuery", "releaseLockSafely"];

function nameOf(expression) {
  if (expression.type === "Identifier") return expression.name;
  if (expression.type === "MemberExpression")
    return nameOf(expression.property);
  return undefined;
}

function takesCode(call) {
  const { callee } = call;
  if (call.type === "NewExpression")
    return CODE_CONSTRUCTORS.includes(nameOf(callee));
  if (callee.type !== "MemberExpression")
    return CODE_FUNCTIONS.includes(nameOf(callee));
  return nameOf(callee) === "query" || nameOf(callee.object) === "logger";
}

const COMPOSES_TEXT =
  /^(?:TemplateLiteral|(?:Conditional|Binary|Logical)Expression)$/;

function isCodeOnly(node) {
  let child = node;
  let parent = node.parent;
  if (parent?.type === "JSXAttribute")
    return NON_TEXT_ATTRIBUTE.test(String(parent.name.name));
  while (parent && COMPOSES_TEXT.test(parent.type)) {
    child = parent;
    parent = parent.parent;
  }
  if (parent?.type === "TaggedTemplateExpression")
    return (
      parent.tag.type === "MemberExpression" &&
      nameOf(parent.tag.object) === "String"
    );
  return Boolean(parent?.arguments?.includes(child)) && takesCode(parent);
}

const CURLY = /[‘’“”]/;
// TypeORM: spreads a list parameter written as `(:...name)`.
const THREE_DOTS = /(?<!\(:)\.\.\./;
const PLEASE_RETRY = /\bplease,? try again\b/i;
const UNABLE = /\bunable to\b/i;
const WISP_FAILED =
  /\bWisp\s+(?:couldn't|can't|didn't|doesn't|hasn't|isn't|won't)\b/;

function copyProblems(value, { namesWisp = false } = {}) {
  const problems = [];
  if (CURLY.test(value)) problems.push({ messageId: "curly" });
  if (THREE_DOTS.test(value)) problems.push({ messageId: "ellipsis" });
  if (PLEASE_RETRY.test(value)) problems.push({ messageId: "please" });
  if (UNABLE.test(value)) problems.push({ messageId: "unable" });
  const wispFailed = !namesWisp && value.match(WISP_FAILED);
  if (wispFailed)
    problems.push({
      messageId: "wispFailed",
      data: { found: wispFailed[0].replace(/\s+/, " ") },
    });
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
    schema: [
      {
        type: "object",
        properties: { namesWisp: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
    messages: {
      curly: "Use straight quotes and apostrophes in UI text.",
      ellipsis: 'Use "…" (one character) instead of "...".',
      please: 'Retry copy says "Try again", without "Please".',
      unable: 'A failure reads "Couldn\'t …", not "Unable to".',
      wispFailed:
        '"{{found}}": leave Wisp out and start with what failed, such as "Couldn\'t …" or "Can\'t …" (docs/wording.md).',
      term: '"{{found}}": the UI calls this "{{use}}" (docs/wording.md).',
    },
  },
  create(context) {
    function check(node, value) {
      for (const problem of copyProblems(value, context.options[0]))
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
        if (isCodeOnly(node)) return;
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
    copyProblems(
      readFileSync(file, "utf8").replace(/&(?:#39|apos);/g, "'"),
    ).map(({ messageId, data = {} }) => {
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
