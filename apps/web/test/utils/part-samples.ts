import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CORE = 'src/components/core';
const CATALOGUE = 'src/catalogue';

export type Sources = Record<string, string>;

const sourceFiles = (folder: string, ending: string) =>
  readdirSync(path.join(ROOT, folder), {recursive: true, encoding: 'utf8'})
    .filter((file) => file.endsWith(ending))
    .map((file) => path.posix.join(folder, file));

const read = (files: string[]): Sources =>
  Object.fromEntries(files.map((file) => [file, readFileSync(path.join(ROOT, file), 'utf8')]));

export const sourcesOfToday = () => read(sourceFiles('src', '.tsx'));
export const catalogueTestsOfToday = () => read(sourceFiles('test/catalogue', '.ts'));

type Prop = {isFixed: boolean; default?: string};
type Part = {file: string; props: Map<string, Prop>};
type Use = {part: string; prop?: string; value?: string; at: string};

const within = (file: string, folder: string) => file.startsWith(`${folder}/`);
const partsOf = (type: ts.Type) => (type.isUnion() ? type.types : [type]);
const fixedValues = (type: ts.Type) =>
  partsOf(type).flatMap((one) => (one.isStringLiteral() || one.isNumberLiteral() ? [one] : []));

function programOf(sources: Sources) {
  const config = ts.readConfigFile(path.join(ROOT, 'tsconfig.app.json'), (file) =>
    ts.sys.readFile(file),
  ).config as unknown;
  const {options} = ts.parseJsonConfigFileContent(config, ts.sys, ROOT);
  const settings = {...options, composite: false, tsBuildInfoFile: undefined};
  const host = ts.createCompilerHost(settings, true);
  const given = new Map(
    Object.entries(sources).map(([file, text]) => [path.join(ROOT, file), text]),
  );
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  host.readFile = (file) => given.get(file) ?? readFile(file);
  host.fileExists = (file) => given.has(file) || fileExists(file);
  const typed = Object.keys(sources).filter(
    (file) => within(file, CORE) || within(file, CATALOGUE),
  );
  return ts.createProgram(
    [...typed.map((file) => path.join(ROOT, file)), path.join(ROOT, 'vite-env.d.ts')],
    settings,
    host,
  );
}

function defaultsOf(signature: ts.Signature) {
  const name = signature.parameters[0]?.valueDeclaration;
  const defaults = new Map<string, string>();
  if (!name || !ts.isParameter(name) || !ts.isObjectBindingPattern(name.name)) return defaults;
  for (const {propertyName, name: local, initializer} of name.name.elements)
    if (initializer && ts.isLiteralExpression(initializer))
      defaults.set((propertyName ?? local).getText(), initializer.text);
  return defaults;
}

function propsOf(checker: ts.TypeChecker, signature: ts.Signature, unseen: ReadonlySet<string>) {
  const props = new Map<string, Prop>();
  const [first] = signature.parameters;
  if (!first) return props;
  const defaults = defaultsOf(signature);
  const own = partsOf(checker.getTypeOfSymbol(first)).flatMap((type) =>
    checker.getPropertiesOfType(type),
  );
  for (const prop of own) {
    const {name} = prop;
    const isInherited = prop.declarations?.every((declaration) =>
      declaration.getSourceFile().fileName.includes('/node_modules/'),
    );
    if (unseen.has(name) || (isInherited && name !== 'disabled')) continue;
    const type = checker.getTypeOfSymbol(prop);
    if (partsOf(type).some((one) => one.getCallSignatures().length > 0)) continue;
    const isFixed = fixedValues(type).length > 0;
    const isSwitch = partsOf(type).every(
      ({flags}) => flags & (ts.TypeFlags.BooleanLiteral | ts.TypeFlags.Undefined),
    );
    const isOptional = (prop.flags & ts.SymbolFlags.Optional) !== 0;
    if (isFixed || isSwitch || isOptional) props.set(name, {isFixed, default: defaults.get(name)});
  }
  return props;
}

function partsIn(program: ts.Program, files: string[], unseen: ReadonlySet<string>) {
  const checker = program.getTypeChecker();
  const parts = new Map<string, Part>();
  for (const file of files) {
    const module = checker.getSymbolAtLocation(program.getSourceFile(path.join(ROOT, file))!);
    for (const symbol of module ? checker.getExportsOfModule(module) : []) {
      if (!/^[A-Z][a-z]/.test(symbol.name) || !(symbol.flags & ts.SymbolFlags.Value)) continue;
      const [signature] = checker.getTypeOfSymbol(symbol).getCallSignatures();
      if (signature) parts.set(symbol.name, {file, props: propsOf(checker, signature, unseen)});
    }
  }
  return parts;
}

function eachElement(source: ts.SourceFile, visit: (element: ts.JsxOpeningLikeElement) => void) {
  const walk = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) visit(node);
    ts.forEachChild(node, walk);
  };
  walk(source);
}

function writtenValues(node: ts.Expression): string[] {
  if (ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return writtenValues(node.expression);
  if (ts.isConditionalExpression(node))
    return [...writtenValues(node.whenTrue), ...writtenValues(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return writtenValues(node.right);
  return [];
}

const NOTHING = new Set([ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword]);

function coreNames(source: ts.SourceFile) {
  const names = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const from = (statement.moduleSpecifier as ts.StringLiteral).text;
    const isCore = from.startsWith('@/components/core/') || within(source.fileName, CORE);
    const bindings = statement.importClause?.namedBindings;
    if (isCore && bindings && ts.isNamedImports(bindings))
      for (const {name, propertyName} of bindings.elements)
        names.set(name.text, (propertyName ?? name).text);
  }
  return names;
}

function usesOnScreens(sources: Sources, parts: Map<string, Part>) {
  const uses: Use[] = [];
  const pieces = new Set<string>();
  for (const [file, text] of Object.entries(sources)) {
    if (within(file, CATALOGUE)) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const names = coreNames(source);
    if (within(file, CORE)) {
      for (const name of names.values()) pieces.add(name);
      continue;
    }
    eachElement(source, (element) => {
      const part = names.get(element.tagName.getText());
      const props = part && parts.get(part)?.props;
      if (!props) return;
      const {line} = source.getLineAndCharacterOfPosition(element.getStart());
      const at = `${file}:${line + 1}`;
      uses.push({part, at});
      for (const attribute of element.attributes.properties) {
        if (!ts.isJsxAttribute(attribute)) continue;
        const prop = attribute.name.getText();
        const known = props.get(prop);
        if (!known) continue;
        const {initializer} = attribute;
        const value =
          initializer && ts.isJsxExpression(initializer) ? initializer.expression : initializer;
        if (value && NOTHING.has(value.kind)) continue;
        const written = known.isFixed && value ? writtenValues(value) : [];
        if (written.length === 0) uses.push({part, prop, at});
        for (const one of written) uses.push({part, prop, value: one, at});
      }
    });
  }
  return {uses, pieces};
}

const isNothing = (checker: ts.TypeChecker, type: ts.Type) =>
  partsOf(type).every(
    (one) =>
      one.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null) ||
      checker.typeToString(one) === 'false',
  );

function shownIn(program: ts.Program, files: string[], parts: Map<string, Part>) {
  const checker = program.getTypeChecker();
  const shown = new Set<string>();
  for (const file of files)
    eachElement(program.getSourceFile(path.join(ROOT, file))!, (element) => {
      const part = element.tagName.getText();
      const props = parts.get(part)?.props;
      if (!props) return;
      shown.add(part);
      const given = new Map<string, ts.Type | string | undefined>();
      for (const attribute of element.attributes.properties) {
        if (ts.isJsxSpreadAttribute(attribute))
          for (const prop of checker.getTypeAtLocation(attribute.expression).getProperties())
            given.set(prop.name, checker.getTypeOfSymbolAtLocation(prop, attribute));
        else {
          const {initializer} = attribute;
          const value =
            initializer && ts.isJsxExpression(initializer) ? initializer.expression : initializer;
          given.set(
            attribute.name.getText(),
            value && ts.isStringLiteral(value)
              ? value.text
              : value && checker.getTypeAtLocation(value),
          );
        }
      }
      for (const [name, prop] of props) {
        const type = given.get(name);
        if (!given.has(name)) {
          if (prop.isFixed) shown.add(`${part} ${name}=${prop.default ?? '?'}`);
        } else if (typeof type === 'string') {
          shown.add(`${part} ${name}`).add(`${part} ${name}=${type}`);
        } else if (!type || !isNothing(checker, type)) {
          shown.add(`${part} ${name}`);
          for (const {value} of type ? fixedValues(type) : [])
            shown.add(`${part} ${name}=${value}`);
        }
      }
    });
  return shown;
}

export function missingSamples(
  sources: Sources,
  {pieces: listed, unseen}: {pieces: Record<string, string[]>; unseen: Record<string, string[]>},
) {
  const program = programOf(sources);
  const files = Object.keys(sources);
  const parts = partsIn(
    program,
    files.filter((file) => within(file, CORE)),
    new Set(Object.values(unseen).flat()),
  );
  const shown = shownIn(
    program,
    files.filter((file) => within(file, CATALOGUE) || within(file, CORE)),
    parts,
  );
  const {uses, pieces} = usesOnScreens(sources, parts);
  const onScreens = new Set(uses.map(({part}) => part));
  const isPiece = (part: string) =>
    Object.values(listed).flat().includes(part) || (pieces.has(part) && !onScreens.has(part));
  const missing = new Map<string, string>();
  for (const [part, {file}] of parts)
    if (!isPiece(part) && !shown.has(part)) missing.set(part, file);
  for (const {part, prop, value, at} of uses) {
    if (!prop || isPiece(part) || missing.has(part)) continue;
    const state = value === undefined ? `${part} ${prop}` : `${part} ${prop}=${value}`;
    const mayBeDefault = value !== undefined && shown.has(`${part} ${prop}=?`);
    if (!shown.has(state) && !mayBeDefault && !missing.has(state)) missing.set(state, at);
  }
  return [...missing].map(([state, at]) => `${state} (${at})`);
}

const PLACEHOLDER = /\$\{[^}]*\}/;
const TEST_NAME = /(?:\$\{[^}]*\}|[\w-])+/g;

const escaped = (text: string) => text.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
const patternOf = (name: string) =>
  new RegExp(`^${name.split(PLACEHOLDER).map(escaped).join('[\\w-]*')}$`);
const isTemplate = (name: string) => PLACEHOLDER.test(name);
const saysEnough = (name: string) => name.split(PLACEHOLDER).join('').length > 2;

function sampleNames(file: string, text: string) {
  const names: string[] = [];
  eachElement(
    ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
    ({attributes}) => {
      for (const attribute of attributes.properties) {
        if (!ts.isJsxAttribute(attribute) || attribute.name.getText() !== 'data-sample') continue;
        const {initializer} = attribute;
        const value =
          initializer && ts.isJsxExpression(initializer) ? initializer.expression : initializer;
        if (value && ts.isStringLiteral(value)) names.push(value.text);
        else if (value && ts.isTemplateLiteral(value)) names.push(value.getText().slice(1, -1));
      }
    },
  );
  return names;
}

function textsIn(file: string, text: string) {
  const texts: string[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isStringLiteral(node)) texts.push(node.text);
    else if (ts.isTemplateLiteral(node)) texts.push(node.getText().slice(1, -1));
    ts.forEachChild(node, walk);
  };
  walk(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return texts;
}

export function unmeasuredSamples(sources: Sources, tests: Sources) {
  const named = new Set(
    Object.entries(tests).flatMap(([file, text]) =>
      textsIn(file, text).flatMap((one) => one.match(TEST_NAME) ?? []),
    ),
  );
  const templates = [...named]
    .filter((name) => isTemplate(name) && saysEnough(name))
    .map(patternOf);
  const isMeasured = (sample: string) =>
    named.has(sample) ||
    templates.some((template) => template.test(sample.split(PLACEHOLDER).join('x'))) ||
    (isTemplate(sample) && [...named].some((name) => patternOf(sample).test(name)));
  return Object.entries(sources)
    .filter(([file]) => within(file, CATALOGUE))
    .flatMap(([file, text]) =>
      sampleNames(file, text)
        .filter((sample) => !isMeasured(sample))
        .map((sample) => `${sample} (${file})`),
    );
}
