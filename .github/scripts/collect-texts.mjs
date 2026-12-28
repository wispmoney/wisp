import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const inRoot = (...parts) => path.join(ROOT, ...parts);
const fromRoot = (file) => path.relative(ROOT, file).split(path.sep).join("/");
const read = (file) => readFileSync(inRoot(file), "utf8");

const ts = createRequire(inRoot("apps/web/package.json"))("typescript");

const SKIPPED_FILES =
  /\.(?:spec|test|gen|d)\.tsx?$|\.json$|\/(?:catalogue|test|migrations|scripts)\/|\/utils\/cn\.ts$/;
const CODE_ATTRIBUTE =
  /^(?:id|key|className|\w+ClassName|htmlFor|href|to|from|name|type|role|rel|target|d|viewBox|fill|stroke\w*|transform|points|autoComplete|inputMode|enterKeyHint|data-.*|aria-(?:controls|labelledby|describedby|owns|haspopup|live|current|orientation))$/;
const CODE_CALLS =
  /^(?:cn|cva|clsx|twMerge|require|querySelector(?:All)?|closest|matches|getElementById|addEventListener|removeEventListener|getPropertyValue|setProperty|removeProperty|toggleAttribute|setAttribute|getAttribute|removeAttribute|hasAttribute|matchMedia|createElement|createFileRoute|lazyRouteComponent|rawQuery|query|releaseLockSafely|getItem|setItem|removeItem|invalidateQueries|where|andWhere|orWhere|leftJoin\w*|innerJoin\w*|select|addSelect|groupBy|orderBy|addOrderBy|getOrThrow|supports|getQueryData|setQueryData|startsWith|endsWith|includes|indexOf|split|getContext|dispatchEvent|postMessage|createHash|digest|import)$/;
const LOG_OBJECT = /^(?:logger|console|Logger)$/i;
const TEXT_PLACE =
  /(?:label|title|description|text|message|copy|heading|subject|preheader|placeholder|hint|help|intro|words?|note|reason|name|announce\w*|status|caption|summary|children|alt|body|action|question|answer)$/i;
const COMPOSES = new Set([
  ts.SyntaxKind.ConditionalExpression,
  ts.SyntaxKind.ParenthesizedExpression,
  ts.SyntaxKind.TemplateSpan,
  ts.SyntaxKind.TemplateExpression,
  ts.SyntaxKind.AsExpression,
  ts.SyntaxKind.SatisfiesExpression,
]);
const JOINS = new Set([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);
const COMPARES = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.InKeyword,
]);

const oneLine = (text) => text.replace(/\s+/g, " ").trim();
const short = (node) => {
  const source = oneLine(node.getText());
  return `{${source.length > 80 ? `${source.slice(0, 79)}…` : source}}`;
};
const calleeName = ({ expression }) =>
  expression.kind === ts.SyntaxKind.ImportKeyword
    ? "import"
    : (expression.name?.text ?? expression.text ?? "");

function shapeOf(value) {
  if (!/\p{L}/u.test(value)) return "no words";
  if (/^(?:https?:|mailto:|data:|\/|\.\/|\.\.\/|#[\w-]+$|@)/.test(value))
    return "address";
  if (
    /\b(?:SELECT|INSERT INTO|UPDATE|DELETE FROM|WHERE|JOIN|ORDER BY|CREATE TABLE|ALTER TABLE|pg_advisory\w*)\b/.test(
      value,
    )
  )
    return "SQL";
  if (/\b(?:IS (?:NOT )?NULL|CASE WHEN|COALESCE|LEAST\(|GREATEST\(|EXTRACT\(|AND \(|ILIKE|interval '|IN \(:|COLLATE|IS DISTINCT|ANY\(:|redis\.call)|"\w+" (?:=|IS)|^return \d|^const \w+ =|^ROW\(|::\w|"\."/.test(value))
    return "SQL";
  if (/^Bearer\b|^[A-Z][A-Za-z]+(?:-[A-Z][A-Za-z]+)+$|\bmax-age=/.test(value))
    return "HTTP";
  if (/^[A-Z]\w+\/[A-Z]\w+$|^T\d\d:\d\d/.test(value)) return "time zone";
  if (/^[EdMyHhmaLPp]+(?:[ ,:.'/–-]+[EdMyHhmaLPp]+)*$/.test(value) && /[dMyHhm]{1,4}/.test(value) && !/^[A-Z]?[a-z]+$/.test(value))
    return "date pattern";
  if (/^(?:\(?(?:min|max|prefers|width|height)[-\w ]*[:<>=])/.test(value))
    return "CSS";
  const words = value.trim().split(/\s+/);
  const styled = words.filter((word) =>
    /^!?-?[a-z\d*@&[(][\w.*&/%,()[\]#'"=>~+-]*[-:[\](][^\s]*$|^(?:flex|grid|hidden|block|relative|absolute|sticky|fixed|truncate|contents|group|peer|border|uppercase|static|inline)$/.test(
      word,
    ),
  );
  if (words.length > 1 && styled.length / words.length > 0.5) return "CSS";
  if (words.length === 1 && /^[a-z\d]/.test(value)) return "one word";
  if (/^[A-Z][A-Z\d_]+$/.test(value)) return "capitals";
  if (words.length === 1 && /[_]|^[A-Z]{2,}\d|^\W|[a-z][A-Z]/.test(value))
    return "code name";
  return "text";
}

function onlyNames(type) {
  if (!type) return false;
  const parts = type.isUnion() ? type.types : [type];
  const texts = parts.filter(
    ({ flags }) =>
      !(
        flags &
        (ts.TypeFlags.Undefined |
          ts.TypeFlags.Null |
          ts.TypeFlags.BooleanLiteral |
          ts.TypeFlags.NumberLiteral)
      ),
  );
  return (
    texts.length > 0 &&
    texts.every(({ flags }) => flags & ts.TypeFlags.StringLiteral)
  );
}

function placeOf(node) {
  let child = node;
  let parent = node.parent;
  let isComposed = false;
  while (
    parent &&
    (COMPOSES.has(parent.kind) ||
      (ts.isBinaryExpression(parent) && JOINS.has(parent.operatorToken.kind)))
  ) {
    if (
      ts.isTemplateSpan(parent) ||
      (ts.isBinaryExpression(parent) &&
        parent.operatorToken.kind === ts.SyntaxKind.PlusToken)
    )
      isComposed = true;
    if (ts.isConditionalExpression(parent) && parent.condition === child)
      return { code: "comparison" };
    child = parent;
    parent = parent.parent;
  }
  return { child, parent, isComposed };
}

function codeReason({ child, parent }, value) {
  if (!parent) return undefined;
  if (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent)
  )
    return "import";
  if (ts.isLiteralTypeNode(parent)) return "type";
  if (ts.isElementAccessExpression(parent) || ts.isCaseClause(parent))
    return "comparison";
  if (
    ts.isBinaryExpression(parent) &&
    COMPARES.has(parent.operatorToken.kind)
  )
    return "comparison";
  if (parent.name === child && !ts.isJsxAttribute(parent)) return "name";
  if (ts.isTaggedTemplateExpression(parent)) return "tagged template";
  if (ts.isExpressionStatement(parent)) return "directive";
  if (ts.isEnumMember(parent)) return "enum value";
  for (let up = parent; up; up = up.parent) {
    if (ts.isJsxAttribute(up)) {
      const name = up.name.getText();
      if (CODE_ATTRIBUTE.test(name)) return `attribute ${name}`;
      break;
    }
    if (ts.isJsxElement(up) || ts.isJsxExpression(up) || ts.isBlock(up)) break;
    if (ts.isDecorator(up)) return "decorator";
    if (ts.isCallExpression(up)) {
      const object = up.expression.expression;
      const objectName = object?.name?.text ?? object?.text ?? "";
      if (LOG_OBJECT.test(objectName)) return "log line";
      if (CODE_CALLS.test(calleeName(up))) return `call ${calleeName(up)}`;
    }
    if (
      ts.isNewExpression(up) &&
      /^(?:Error|TypeError|RangeError|RegExp|URL|Logger|Set|Intl\w*|DateTimeFormat|MutationObserver)$/.test(
        calleeName(up),
      ) &&
      !(calleeName(up) === "Set" && /\s|^\p{Lu}/u.test(value))
    )
      return `new ${calleeName(up)}`;
    if (
      ts.isVariableDeclaration(up) &&
      /class(?:es|Name)?$|^(?:[A-Z\d]+_)?(?:SQL|ID|KEY)(?:_[A-Z]+)?$/i.test(up.name.getText())
    )
      return `variable ${up.name.getText()}`;
    if (
      ts.isPropertyAssignment(up) &&
      /^(?:className|\w*ClassName|style|stroke|fill|as|queryKey|mutationKey|to|href|key|id|type|role|code|provider|flag|pattern|format)$/.test(
        up.name.getText(),
      ) &&
      !/\s.*[.?…]$/.test(value)
    )
      return `property ${up.name.getText()}`;
  }
  return undefined;
}

function nearestName(node) {
  for (let up = node.parent; up; up = up.parent) {
    if (ts.isJsxAttribute(up)) return up.name.getText();
    if (ts.isJsxElement(up)) return up.openingElement.tagName.getText();
    if (
      (ts.isPropertyAssignment(up) ||
        ts.isVariableDeclaration(up) ||
        ts.isFunctionDeclaration(up) ||
        ts.isMethodDeclaration(up) ||
        ts.isPropertyDeclaration(up)) &&
      up.name
    )
      return oneLine(up.name.getText());
    if (ts.isCallExpression(up) && /^(?:describe|registerTool)$/.test(calleeName(up)))
      return calleeName(up);
  }
  return "";
}

function kindOf(node) {
  for (let up = node.parent; up; up = up.parent) {
    if (ts.isJsxAttribute(up)) {
      const name = up.name.getText();
      if (/^aria-|spoken|announce/i.test(name)) return "spoken";
      if (name === "alt") return "picture";
      if (name === "placeholder") return "field hint";
      return "shown";
    }
    if (ts.isJsxElement(up) || ts.isJsxFragment(up)) return "shown";
  }
  return "";
}

const isText = (child) =>
  ts.isJsxText(child) && !child.containsOnlyTriviaWhiteSpaces;

const entities = { amp: "&", lt: "<", gt: ">", nbsp: " ", quot: '"', apos: "'" };
const decoded = (text) =>
  text.replace(/&(\w+);/g, (whole, name) => entities[name] ?? whole);

function jsxWords(node) {
  const words = node.children.map((child) => {
    if (ts.isJsxText(child))
      return /^\s*\n|\n\s*$/.test(child.text)
        ? decoded(
            child.text
              .replace(/^\s*\n\s*|\s*\n\s*$/g, "")
              .replace(/\s*\n\s*/g, " "),
          )
        : decoded(child.text);
    if (ts.isJsxExpression(child)) {
      const { expression } = child;
      if (!expression) return "";
      if (ts.isStringLiteralLike(expression)) return expression.text;
      return ts.isTemplateExpression(expression)
        ? templateWords(expression)
        : short(expression);
    }
    if (ts.isJsxElement(child) || ts.isJsxFragment(child))
      return jsxWords(child) || "{…}";
    return `{${child.tagName.getText()}}`;
  });
  return oneLine(words.join(""));
}

function templateWords(node) {
  return (
    node.head.text +
    node.templateSpans
      .map(({ expression, literal }) => short(expression) + literal.text)
      .join("")
  );
}

function sumWords(node) {
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  )
    return sumWords(node.left) + sumWords(node.right);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) return templateWords(node);
  return short(node);
}

const startsSum = (node) =>
  ts.isBinaryExpression(node) &&
  node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
  !(
    ts.isBinaryExpression(node.parent) &&
    node.parent.operatorToken.kind === ts.SyntaxKind.PlusToken
  );

function hasWords(node) {
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return true;
  return (
    ts.isBinaryExpression(node) && (hasWords(node.left) || hasWords(node.right))
  );
}

function leftByPlace(file, place, text) {
  if (/_INSTRUCTIONS$|_PROMPT$/.test(place)) return "instruction to a model";
  if (/\/file-import\/parsers?\//.test(file) && !/[.?…]$/.test(text))
    return "word in a bank's file";
  if (file === "packages/contracts/src/banks.ts" && place === "name")
    return "bank";
  return undefined;
}

function readSource(source, checker, add) {
  const report = (node, value, forced) => {
    const text = oneLine(value);
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const place = placeOf(node);
    const found = {
      text,
      file: fromRoot(source.fileName),
      line,
      place: nearestName(node),
      kind: kindOf(node),
    };
    const reason = forced
      ? undefined
      : (place.code ??
        codeReason(place, text) ??
        leftByPlace(found.file, found.place, text));
    if (reason) return add({ ...found, left: reason });
    const words = text.replace(/\{[^}]*\}/g, "").trim();
    const shape = forced && /\p{L}/u.test(words) ? "text" : shapeOf(words);
    if (shape === "text") {
      const named = !/\s/.test(text) && onlyNames(checker?.getContextualType(node));
      return add(named ? { ...found, unsure: "one of a fixed set" } : found);
    }
    if (
      /^(?:one word|code name|capitals)$/.test(shape) &&
      !onlyNames(checker?.getContextualType(node)) &&
      (place.isComposed ||
        (place.parent && ts.isJsxExpression(place.parent)) ||
        (shape !== "capitals" && TEXT_PLACE.test(found.place)))
    )
      return add({ ...found, unsure: shape });
    return add({ ...found, left: shape });
  };
  const visit = (node) => {
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const inSentence =
        (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent)) &&
        node.parent.children.some(isText);
      if (!inSentence && node.children.some(isText))
        report(node, jsxWords(node), true);
    } else if (startsSum(node) && hasWords(node)) {
      report(node, sumWords(node));
    } else if (ts.isTemplateExpression(node)) {
      if (!ts.isBinaryExpression(node.parent) || !hasSum(node.parent))
        report(node, templateWords(node));
    } else if (ts.isStringLiteralLike(node)) {
      if (!ts.isBinaryExpression(node.parent) || !hasSum(node.parent))
        report(node, node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const hasSum = ({ operatorToken }) =>
  operatorToken.kind === ts.SyntaxKind.PlusToken;

function programOf(app) {
  const file = inRoot(app, app.includes("web") ? "tsconfig.app.json" : "tsconfig.json");
  const { config } = ts.readConfigFile(file, ts.sys.readFile);
  const { options, fileNames } = ts.parseJsonConfigFileContent(
    config,
    ts.sys,
    path.dirname(file),
  );
  return ts.createProgram(fileNames, { ...options, noEmit: true });
}

function importsOf(program, source) {
  const found = [];
  const follow = (specifier) => {
    const { resolvedModule } = ts.resolveModuleName(
      specifier.text,
      source.fileName,
      program.getCompilerOptions(),
      ts.sys,
    );
    if (resolvedModule && !resolvedModule.isExternalLibraryImport)
      found.push(resolvedModule.resolvedFileName);
  };
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      !node.importClause?.isTypeOnly
    )
      follow(node.moduleSpecifier);
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      ts.isStringLiteralLike(node.arguments[0])
    )
      follow(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const PAGES = [
  [/^index$/, "Home"],
  [/^__root$|^settings\/route$/, "Every page"],
  [/^accounts\/index$/, "Accounts"],
  [/^accounts\/\$/, "One account"],
  [/^add-data$|^import$/, "Add data"],
  [/^transactions\/|^bank-transactions\//, "Transactions"],
  [/^trends\/index$/, "Trends"],
  [/^trends\/categories/, "Trends, one category"],
  [/^upcoming\//, "Upcoming"],
  [/^stats\//, "Stats (operator)"],
  [/^settings\/index$/, "Settings"],
  [/^settings\/(\w+)/, "Settings, $1"],
];

function pageName(route) {
  for (const [pattern, name] of PAGES) {
    const match = route.match(pattern);
    if (match) return name.replace("$1", match[1] ?? "");
  }
  return capitalized(route.replace(/-/g, " ").replace(/\/index$/, ""));
}

function pagesByFile(program) {
  const routes = inRoot("apps/web/src/routes/");
  const pages = new Map();
  const sources = program.getSourceFiles().filter(
    ({ fileName }) => fileName.startsWith(routes) && !/\/-/.test(fileName),
  );
  for (const start of sources) {
    const page = pageName(start.fileName.slice(routes.length).replace(/\.tsx?$/, ""));
    const seen = new Set();
    const queue = [start.fileName];
    while (queue.length > 0) {
      const file = queue.pop();
      const source = !seen.has(file) && program.getSourceFile(file);
      seen.add(file);
      if (!source || /\/(?:router|routeTree\.gen)\.ts$/.test(file)) continue;
      if (file !== start.fileName && file.startsWith(routes)) continue;
      pages.set(file, (pages.get(file) ?? new Set()).add(page));
      queue.push(...importsOf(program, source));
    }
  }
  return pages;
}

const WEB_PLACES = {
  "add-data": "Add data",
  "file-import": "Add data: files",
  auth: "Sign up, log in and passwords",
  banking: "Transactions, accounts and categories: shared parts",
  "reporting-currency": "Main currency",
  operator: "Stats (operator)",
  support: "Help, privacy, terms and support",
};

const capitalized = (words) => words[0].toUpperCase() + words.slice(1);

function webPlace(file) {
  const feature = file.match(/\/features\/([\w-]+)\//)?.[1];
  if (!feature) return "Parts of every page";
  return WEB_PLACES[feature] ?? capitalized(feature.replace(/-/g, " "));
}

function pagesOf(file, pages) {
  const all = [...(pages.get(inRoot(file)) ?? [])].sort();
  if (all.length === 0) return "start of the app";
  const own = all.filter((page) => page !== "Every page");
  if (own.length < all.length) return "over any page";
  return own.length > 5 ? `${own.length} pages` : own.join(", ");
}

const API_PLACES = [
  [/\/mcp\//, "AI tools"],
  [/\/core\/config\//, "Set-up messages (whoever runs Wisp)"],
  [/\/test-data\//, "Test data (developers)"],
  [/\/core\/operator-alert\/|\/operator\/|coverage-digest|pending-provider-delete/, "Emails to the operator"],
  [/\/notifications\/|\/alerts\//, "Notifications and alert emails"],
  [/\/data-export\/|\/export\//, "Exported files"],
  [/\/core\/email\//, "Emails"],
  [/^packages\/contracts\//, "API messages and shared names"],
];

const apiPlace = (file) => ({
  screen:
    API_PLACES.find(([pattern]) => pattern.test(file))?.[1] ??
    `API: ${(file.match(/(?:modules|core)\/([\w-]+)/)?.[1] ?? "start").replace(/-/g, " ")}`,
});

function readTemplates(add) {
  const base = "apps/api/src/app/core/email/templates";
  const files = readdirSync(inRoot(base), { recursive: true }).filter((name) =>
    name.endsWith(".hbs"),
  );
  for (const name of files.sort()) {
    const file = `${base}/${name}`;
    const source = read(file)
      .replace(/<(style|title)[\s\S]*?<\/\1>/g, blank)
      .replace(/<!--[\s\S]*?-->/g, blank);
    const lineAt = (index) => source.slice(0, index).split("\n").length;
    const screen = `Email: ${name.replace(/^partials\/|\.hbs$/g, "")}`;
    const say = (index, text, kind) => {
      const value = oneLine(decoded(text));
      if (/\p{L}/u.test(value.replace(/\{+[^}]*\}+/g, "")))
        add({ text: value, file, line: lineAt(index), place: kind, kind, screen });
    };
    for (const { 1: key, 2: value, index } of source.matchAll(
      /\b(subject|preheader|text|title|alt)=("[^"]*"|\(concat[^)]*\))/g,
    ))
      say(
        index,
        value.startsWith("(")
          ? value
              .slice(8, -1)
              .replace(/"([^"]*)"|([\w.@]+)/g, (_, words, field) =>
                field ? `{${field}}` : words,
              )
              .trim()
          : value.slice(1, -1),
        { subject: "subject", preheader: "preview line", alt: "picture" }[key] ??
          "button",
      );
    for (const { 1: tag, 2: inside, index } of source.matchAll(
      /<(h1|h2|p|td|a|li|strong)\b[^>]*>((?:(?!<(?:p|h1|h2|td|table|li)\b)[\s\S])*?)<\/\1>/g,
    ))
      say(index, inside.replace(/<[^>]+>/g, ""), tag === "h1" ? "title" : "sentence");
  }
}

const blank = (text) => text.replace(/[^\n]/g, " ");

function readPages(add) {
  const file = "apps/web/index.html";
  const source = read(file);
  for (const { 1: tag, 2: content, index } of source.matchAll(
    /<title>()([^<]*)<\/title>|<meta\b[^>]*?(?:name|property)="(?:description|og:[\w:]+)"\s+content="([^"%]*)"/g,
  ))
    add({
      text: content || tag || source.slice(index).match(/content="([^"]*)"/)?.[1] || "",
      file,
      line: source.slice(0, index).split("\n").length,
      place: "page",
      kind: "page title or description",
      screen: "Start of the app",
    });
  const manifest = "apps/web/public/manifest.webmanifest";
  const values = JSON.parse(read(manifest));
  for (const key of ["name", "short_name", "description"])
    add({ text: values[key], file: manifest, line: 1, place: key, kind: "installed app", screen: "Start of the app" });
  const nginx = "apps/web/nginx/wisp.conf";
  for (const { 1: text, index } of read(nginx).matchAll(/return\s+\d+\s+['"]([^'"]+)['"]/g))
    add({ text, file: nginx, line: read(nginx).slice(0, index).split("\n").length, place: "return", kind: "shown", screen: "Start of the app" });
}

export function collectTexts() {
  const kept = [];
  const web = programOf("apps/web");
  const pages = pagesByFile(web);
  const readProgram = (program, folders, screenOf) => {
    const checker = program.getTypeChecker();
    for (const source of program.getSourceFiles()) {
      const file = fromRoot(source.fileName);
      if (!folders.some((folder) => file.startsWith(folder))) continue;
      if (SKIPPED_FILES.test(file)) continue;
      readSource(source, checker, (found) => kept.push({ ...found, ...screenOf(file) }));
    }
  };
  readProgram(web, ["apps/web/src/"], (file) => ({
    screen: webPlace(file),
    pages: pagesOf(file, pages),
  }));
  readProgram(web, ["packages/contracts/src/"], apiPlace);
  readProgram(programOf("apps/api"), ["apps/api/src/"], apiPlace);
  for (const name of ["browser-check.js", "first-theme.js"]) {
    const file = `apps/web/public/${name}`;
    const source = ts.createSourceFile(inRoot(file), read(file), ts.ScriptTarget.ES2022, true);
    readSource(source, undefined, (found) => kept.push({ ...found, screen: "Start of the app" }));
  }
  readTemplates((found) => kept.push(found));
  readPages((found) => kept.push(found));
  return kept.filter(({ text }) => /\p{L}/u.test(text));
}

const cell = (text) => text.replaceAll("|", "\\|");

function tables(found) {
  return [...Map.groupBy(found, ({ file }) => file)].flatMap(([file, inFile]) => [
    "",
    `### ${file}${inFile[0].pages ? ` (${inFile[0].pages})` : ""}`,
    "",
    "| Text | How | Line |",
    "| --- | --- | --- |",
    ...inFile.map(
      ({ text, kind, place, line }) =>
        `| ${cell(text)} | ${cell([...new Set([kind, place])].filter(Boolean).join(", "))} | ${line} |`,
    ),
  ]);
}

function writeLists(folder) {
  const all = collectTexts();
  const texts = all.filter(({ left, unsure }) => !left && !unsure);
  const unsure = all.filter((found) => found.unsure);
  const left = all.filter((found) => found.left);
  const byScreen = Map.groupBy(texts, ({ screen }) => screen);
  const screens = [...byScreen].sort(([one], [other]) => one.localeCompare(other));
  mkdirSync(folder, { recursive: true });
  const write = (name, lines) =>
    writeFileSync(path.join(folder, name), `${lines.join("\n")}\n`);
  write("texts.md", [
    "# Every text a person can read or hear in Wisp",
    "",
    `${texts.length} texts, ${new Set(texts.map(({ text }) => text)).size} different. A part in braces is filled in by the app.`,
    "",
    ...screens.map(([screen, found]) => `- ${screen}: ${found.length}`),
    ...screens.flatMap(([screen, found]) => ["", `## ${screen}`, ...tables(found)]),
  ]);
  write("unsure.md", [
    "# Words the script can't place: part of a sentence, or a name in the code",
    ...tables(unsure),
  ]);
  write(
    "left-out.tsv",
    left.map(({ left: reason, text, file, line }) => [reason, text, `${file}:${line}`].join("\t")),
  );
  writeFileSync(path.join(folder, "texts.json"), `${JSON.stringify([...texts, ...unsure], null, 1)}\n`);
  console.log(`${texts.length} texts, ${unsure.length} unsure, ${left.length} left out as code`);
}

if (process.argv[1] === import.meta.filename) {
  if (!process.argv[2]) throw new Error("Usage: collect-texts.mjs <folder>");
  writeLists(path.resolve(process.argv[2]));
}
