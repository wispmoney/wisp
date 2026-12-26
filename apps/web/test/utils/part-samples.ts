import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import type {Expectation} from '../catalogue/expected';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CORE = 'src/components/core/';
const CATALOGUE = 'src/catalogue/';
const CHOOSES = [
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
];
const OPENED_BY = ['opener', 'onOpenChange'];

export type Sources = Record<string, string>;
export type Exceptions = {
  unseen: Record<string, string[]>;
  notAsked: Record<string, string[]>;
  shownBy: Record<string, string[]>;
};
type Prop = {isFixed: boolean; default?: string};
type Part = {name: string; file: string; props: Map<string, Prop>};
type Element = ts.JsxOpeningLikeElement;

export const sourcesOfToday = (): Sources =>
  Object.fromEntries(
    readdirSync(path.join(ROOT, 'src'), {recursive: true, encoding: 'utf8'})
      .filter((file) => file.endsWith('.tsx'))
      .map((file) => [`src/${file}`, readFileSync(path.join(ROOT, 'src', file), 'utf8')]),
  );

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
  return ts.createProgram([...given.keys(), path.join(ROOT, 'vite-env.d.ts')], settings, host);
}

const membersOf = (type: ts.Type) => (type.isUnion() ? type.types : [type]);
const isFixed = (type: ts.Type) => type.isStringLiteral() || type.isNumberLiteral();
const isSwitch = ({flags}: ts.Type) =>
  (flags & (ts.TypeFlags.BooleanLiteral | ts.TypeFlags.Undefined)) !== 0;

const textOfLiteral = (value: ts.Expression) => {
  if (value.kind === ts.SyntaxKind.TrueKeyword) return 'true';
  return ts.isLiteralExpression(value) ? value.text : undefined;
};

function bindingsOf(checker: ts.TypeChecker, part: ts.Symbol) {
  const functionIn = (node: ts.Node): ts.SignatureDeclaration | undefined =>
    ts.isFunctionLike(node) ? node : ts.forEachChild(node, functionIn);
  const body = part.valueDeclaration && functionIn(part.valueDeclaration);
  const given = body?.parameters[0]?.name;
  if (!body || !given) return [];
  if (ts.isObjectBindingPattern(given)) return [...given.elements];
  const bindings: ts.BindingElement[] = [];
  const walk = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      checker.getSymbolAtLocation(node.initializer) === checker.getSymbolAtLocation(given)
    )
      bindings.push(...node.name.elements);
    ts.forEachChild(node, walk);
  };
  walk(body);
  return bindings;
}

function propsOf(checker: ts.TypeChecker, given: ts.Symbol, bindings: ts.BindingElement[]) {
  const members = membersOf(checker.getTypeOfSymbol(given));
  const props = new Map<string, Prop>();
  for (const name of new Set(
    members.flatMap((type) => type.getProperties().map((one) => one.name)),
  )) {
    const all = members.map((type) => type.getProperty(name));
    const types = all.flatMap((one) => (one ? membersOf(checker.getTypeOfSymbol(one)) : []));
    const isInherited = all.every((one) =>
      one?.declarations?.every((at) => at.getSourceFile().fileName.includes('/node_modules/')),
    );
    if (isInherited && name !== 'disabled') continue;
    const isOptional = all.some((one) => !one || one.flags & ts.SymbolFlags.Optional);
    if (!isOptional && !types.some(isFixed) && !types.every(isSwitch)) continue;
    const initializer = bindings.find(
      (one) => (one.propertyName ?? one.name).getText() === name,
    )?.initializer;
    props.set(name, {
      isFixed: types.some(isFixed),
      default: initializer && textOfLiteral(initializer),
    });
  }
  return props;
}

function partsOf(program: ts.Program) {
  const checker = program.getTypeChecker();
  const parts = new Map<ts.Symbol, Part>();
  for (const source of program.getSourceFiles()) {
    const file = path.relative(ROOT, source.fileName);
    const module = file.startsWith(CORE) && checker.getSymbolAtLocation(source);
    for (const symbol of module ? checker.getExportsOfModule(module) : []) {
      if (!/^[A-Z][a-z]/.test(symbol.name) || !(symbol.flags & ts.SymbolFlags.Value)) continue;
      const [signature] = checker.getTypeOfSymbol(symbol).getCallSignatures();
      if (!signature) continue;
      const [given] = signature.parameters;
      const props = given
        ? propsOf(checker, given, bindingsOf(checker, symbol))
        : new Map<string, Prop>();
      parts.set(symbol, {name: symbol.name, file, props});
    }
  }
  return parts;
}

const attributeOf = ({attributes}: Element, name: string) => {
  const found = attributes.properties.find((one) => one.name?.getText() === name);
  return found && ts.isJsxAttribute(found) ? found : undefined;
};
const valueOf = ({initializer}: ts.JsxAttribute) =>
  initializer && ts.isJsxExpression(initializer) ? initializer.expression : initializer;
const elementOf = (node: ts.Node) => {
  if (ts.isJsxElement(node)) return node.openingElement;
  return ts.isJsxSelfClosingElement(node) ? node : undefined;
};

function textsOf(checker: ts.TypeChecker, value: ts.Expression): string[] {
  if (ts.isStringLiteralLike(value)) return [value.text];
  if (ts.isTemplateExpression(value))
    return value.templateSpans.reduce(
      (texts, {expression, literal}) =>
        texts.flatMap((text) =>
          textsOf(checker, expression).map((one) => `${text}${one}${literal.text}`),
        ),
      [value.head.text],
    );
  return membersOf(checker.getTypeAtLocation(value)).map((type) =>
    type.isStringLiteral() ? type.value : `{${value.getText()}}`,
  );
}

const isChoice = (node: ts.Node) =>
  ts.isConditionalExpression(node) ||
  (ts.isBinaryExpression(node) && CHOOSES.includes(node.operatorToken.kind));

const isSameVariable = (checker: ts.TypeChecker, one: ts.Expression, other: ts.Expression) =>
  ts.isIdentifier(one) &&
  ts.isIdentifier(other) &&
  checker.getSymbolAtLocation(one) === checker.getSymbolAtLocation(other) &&
  checker.getTypeAtLocation(one) === checker.getTypeAtLocation(other);

const isInName = (checker: ts.TypeChecker, value: ts.Expression, name: ts.Expression) =>
  (ts.isTemplateExpression(name)
    ? name.templateSpans.map(({expression}) => expression)
    : [name]
  ).some((part) => isSameVariable(checker, part, value));

function outcomesOf(checker: ts.TypeChecker, {name, props}: Part, element: Element) {
  const outcomes = new Map<string, {states: Set<string | undefined>; value?: ts.Expression}>();
  const omitted = (prop: string) => {
    const {default: standard, isFixed} = props.get(prop)!;
    if (standard === undefined) return undefined;
    return isFixed ? `${name} ${prop}=${standard}` : `${name} ${prop}`;
  };
  const set = (prop: string, types: (ts.Type | string)[], value?: ts.Expression) => {
    const known = props.get(prop);
    const outcome = (type: ts.Type | string): string | undefined => {
      if (typeof type === 'string')
        return known?.isFixed ? `${name} ${prop}=${type}` : `${name} ${prop}`;
      if (type.flags & ts.TypeFlags.Undefined) return omitted(prop);
      if (type.flags & ts.TypeFlags.Null) return undefined;
      if (checker.typeToString(type) === 'false')
        return known?.default === 'true' ? `${name} ${prop}=false` : undefined;
      return type.isStringLiteral() || type.isNumberLiteral()
        ? outcome(String(type.value))
        : `${name} ${prop}`;
    };
    if (known) outcomes.set(prop, {states: new Set(types.map(outcome)), value});
  };
  const spread = (members: ts.Type[]) => {
    for (const prop of props.keys()) {
      const given = members.map((type) => type.getProperty(prop));
      if (!given.some(Boolean)) continue;
      const before = given.every(Boolean) ? [] : outcomes.get(prop)!.states;
      set(
        prop,
        given.flatMap((one) => (one ? membersOf(checker.getTypeOfSymbol(one)) : [])),
      );
      for (const state of before) outcomes.get(prop)!.states.add(state);
    }
  };
  for (const prop of props.keys()) outcomes.set(prop, {states: new Set([omitted(prop)])});
  for (const attribute of element.attributes.properties)
    if (ts.isJsxSpreadAttribute(attribute))
      spread(membersOf(checker.getTypeAtLocation(attribute.expression)));
    else {
      const value = valueOf(attribute);
      const isText = !value || ts.isStringLiteral(value);
      set(
        attribute.name.getText(),
        isText ? [value?.text ?? 'true'] : membersOf(checker.getTypeAtLocation(value)),
        value,
      );
    }
  return [...outcomes.values()];
}

function sampleOf(checker: ts.TypeChecker, element: Element, tests: Expectation[]) {
  const names = (sample: ts.JsxAttribute) => textsOf(checker, valueOf(sample)!);
  let isOpened = false;
  let isSure = true;
  let outermost: ts.Node = element;
  for (let at: ts.Node = element; !ts.isSourceFile(at); at = at.parent) {
    const around = at === element ? element : elementOf(at);
    isSure &&= isOpened || !isChoice(at);
    if (around || ts.isJsxFragment(at)) outermost = at;
    if (!around) continue;
    isOpened ||= OPENED_BY.some((name) => attributeOf(around, name));
    const sample = isOpened ? undefined : attributeOf(around, 'data-sample');
    if (!sample) continue;
    const isMeasured = names(sample).every((name) => tests.some((test) => test.sample === name));
    return {isMeasured: isMeasured && isSure, name: valueOf(sample)};
  }
  const openers: boolean[] = [];
  const walk = (node: ts.Node) => {
    const around = elementOf(node);
    const sample = around && attributeOf(around, 'data-sample');
    if (sample) {
      const isNamedAs = (use: 'opener' | 'sample') =>
        names(sample).some((name) => tests.some((test) => test[use] === name));
      const isMeasured = isNamedAs('opener');
      if (isMeasured || (attributeOf(around, 'onClick') && !isNamedAs('sample')))
        openers.push(isMeasured);
    }
    ts.forEachChild(node, walk);
  };
  if (isOpened) walk(outermost);
  return {isMeasured: isSure && openers.length > 0 && openers.every(Boolean)};
}

export function missingSamples(sources: Sources, tests: Expectation[], exceptions: Exceptions) {
  const program = programOf(sources);
  const checker = program.getTypeChecker();
  const parts = partsOf(program);
  const shown = new Set<string>();
  const uses: {state: string; at: string}[] = [];
  for (const {name, file} of parts.values()) uses.push({state: name, at: file});
  for (const file of Object.keys(sources)) {
    const source = program.getSourceFile(path.join(ROOT, file))!;
    const walk = (node: ts.Node) => {
      ts.forEachChild(node, walk);
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const symbol = checker.getSymbolAtLocation(node.tagName);
      const isAlias = symbol && symbol.flags & ts.SymbolFlags.Alias;
      const part = symbol && parts.get(isAlias ? checker.getAliasedSymbol(symbol) : symbol);
      if (!part) return;
      const outcomes = [{states: new Set([part.name])}, ...outcomesOf(checker, part, node)];
      const at = `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      if (!file.startsWith(CATALOGUE)) {
        for (const state of outcomes.flatMap(({states}) => [...states]))
          if (state) uses.push({state, at});
        return;
      }
      const {isMeasured, name} = sampleOf(checker, node, tests);
      for (const {states, value} of outcomes)
        if (isMeasured && (states.size === 1 || (value && name && isInName(checker, value, name))))
          for (const state of states) if (state) shown.add(state);
    };
    walk(source);
  }
  const {unseen, notAsked, shownBy} = exceptions;
  const listed = [unseen, notAsked, shownBy].flatMap((list) => Object.values(list).flat());
  const excusing = new Set<string>();
  const missing = new Map<string, string>();
  for (const {state, at} of uses.filter((use) => !shown.has(use.state))) {
    const [part, prop = ''] = state.split(/[ =]/);
    const isIn = (list: Record<string, string[]>, names: string[]) =>
      names.find((name) => Object.values(list).flat().includes(name));
    const excuse =
      isIn(unseen, [prop, `${part} ${prop}`]) ??
      isIn(notAsked, [part]) ??
      (at.startsWith(CORE) ? isIn(shownBy, [part, state]) : undefined);
    if (excuse) excusing.add(excuse);
    else if (!missing.has(state)) missing.set(state, at);
  }
  return [
    ...Object.keys(shownBy)
      .filter((holder) => !shown.has(holder))
      .map((holder) => `${holder} (shows other parts)`),
    ...[...missing].map(([state, at]) => `${state} (${at})`),
    ...listed
      .filter((name) => !excusing.has(name))
      .map((name) => `${name} (excuses nothing: delete it)`),
  ];
}
