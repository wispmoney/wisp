import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const TERMS = [
  { avoid: /\bsynchroni[sz]/i, use: "sync" },
  { avoid: /\bre-?authori[sz]/i, use: "reconnect" },
  { avoid: /\bsign(?:ed|ing)?[- ](?:in|out)\b/i, use: "log in or log out" },
  { avoid: /\brate limit exceeded\b/i, use: "Too many requests" },
  {
    avoid: /\b(?:money|internal) movements?\b/i,
    use: "own transfers and exchanges",
  },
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
  { avoid: /\btry again later\b/i, use: "Try again in a moment" },
  { avoid: /\boverdue\b/i, use: "late" },
  { avoid: /\bautomatic (?:updates|sync)\b/i, use: "bank sync" },
  { avoid: /\brate-limited\b/i, use: "The bank limits syncing" },
  { avoid: /\bunlink(?:ed)? from\b/i, use: "kept apart from" },
  { avoid: /\bverification links?\b/i, use: "confirmation link" },
  { avoid: /\bAI limits?\b/i, use: "AI allowance" },
  { avoid: /\bAI providers?\b/i, use: "AI service" },
];

const NON_TEXT_ATTRIBUTE =
  /^(?:id|key|className|htmlFor|href|to|name|type|role|data-.*|aria-(?:controls|labelledby|describedby|owns))$/;

const CODE_CONSTRUCTORS = ["Error", "RegExp"];
const CODE_FUNCTIONS = ["rawQuery", "releaseLockSafely"];

function nameOf(expression) {
  if (!expression) return undefined;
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
const PLEASE = /\bplease\b/i;
const UNABLE = /\bunable to\b/i;
const WISP_FAILED =
  /\bWisp\s+(?:couldn't|can't|didn't|doesn't|hasn't|isn't|won't)\b/;
const SERVER = /(?<!\bMCP\s+)\bservers?\b/i;
const FIELD_IN_OTHER_APPS = "Server URL";
const MONTH =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const THROUGH_DATE = new RegExp(
  `\\b[Tt]hrough\\s+(?:(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)\\b|(?:\\d{1,2}\\s+)?${MONTH}\\b|(?:19|20)\\d{2}\\b|today\\b|yesterday\\b)`,
);
const ENDS_IN_THROUGH = /\bthrough\s+$/i;
const THROUGH_EXPRESSION = /\bthrough\s+\{\{([^}]*)\}\}/gi;
const DATE_WORD = /^(?:day|date|month|today|yesterday)$/i;
const FORMAT_WORD = /^(?:format|parse)$/i;
const DATE_PATTERN = /\b(?:do|d{1,2}|M{1,4}|L{1,4}|y{2,4}|E{1,4}|P{1,4})\b/;
const BETWEEN_WORDS = /[^A-Za-z]+|(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/;

const hasWord = (name = "", word) =>
  name.split(BETWEEN_WORDS).some((part) => word.test(part));

const isDatePattern = ({ type, value }) =>
  type === "Literal" && typeof value === "string" && DATE_PATTERN.test(value);

function isDate(expression) {
  if (!/^(?:Call|New)Expression$/.test(expression?.type))
    return hasWord(nameOf(expression), DATE_WORD);
  const name = nameOf(expression.callee);
  return (
    hasWord(name, DATE_WORD) ||
    (hasWord(name, FORMAT_WORD) &&
      expression.arguments.some((one) => isDate(one) || isDatePattern(one)))
  );
}

const saysThroughDate = (value) =>
  THROUGH_DATE.test(value) ||
  [...value.matchAll(THROUGH_EXPRESSION)].some(([, inside]) =>
    hasWord(inside, DATE_WORD),
  );

function copyProblems(
  source,
  { namesWisp = false, namesServer = false } = {},
) {
  const value = source.replace(/\s+/g, " ");
  const problems = [];
  if (CURLY.test(value)) problems.push({ messageId: "curly" });
  if (THREE_DOTS.test(value)) problems.push({ messageId: "ellipsis" });
  if (PLEASE.test(value)) problems.push({ messageId: "please" });
  if (UNABLE.test(value)) problems.push({ messageId: "unable" });
  if (saysThroughDate(value)) problems.push({ messageId: "through" });
  if (
    !namesServer &&
    value.trim() !== FIELD_IN_OTHER_APPS &&
    SERVER.test(value)
  )
    problems.push({ messageId: "server" });
  const wispFailed = !namesWisp && value.match(WISP_FAILED);
  if (wispFailed)
    problems.push({
      messageId: "wispFailed",
      data: { found: wispFailed[0] },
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
        properties: {
          namesWisp: { type: "boolean" },
          namesServer: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      curly: "Use straight quotes and apostrophes in UI text.",
      ellipsis: 'Use "…" (one character) instead of "...".',
      please:
        'Say it without "Please": "Try again.", "Enter your password." (docs/wording.md).',
      unable: 'A failure reads "Couldn\'t …", not "Unable to".',
      through:
        'Before a date, a label says "to 26 Dec" and a sentence "up to and including 26 December", not "through" (docs/wording.md).',
      server:
        'No "server" in a text a person reads: say what happened, such as "Something went wrong on our side." (docs/wording.md).',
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
    function checkBeforeDate(node, value, next) {
      if (ENDS_IN_THROUGH.test(value) && isDate(next))
        context.report({ node, messageId: "through" });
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
        const value = node.value.cooked ?? node.value.raw;
        check(node, value);
        const { quasis, expressions } = node.parent;
        checkBeforeDate(node, value, expressions?.[quasis.indexOf(node)]);
      },
      JSXText(node) {
        check(node, node.value);
        const { children } = node.parent;
        const next = children[children.indexOf(node) + 1];
        checkBeforeDate(node, node.value, next?.expression);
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
