import path from 'node:path';
import {fileURLToPath} from 'node:url';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

const PARTS = [
  'transactions',
  'merchants',
  'file-import',
  'add-data',
  'reporting-currency',
  'notifications',
  'support',
  'install',
];
const SCREENS = ['home', 'trends', 'upcoming', 'accounts', 'settings', 'auth', 'operator'];
const SHARED = {name: 'shared', layer: 'shared'};
const LAYERS = ['shared', 'banking', 'part', 'screen', 'app', 'catalogue'];

const FOLDERS_BEFORE_THE_MOVE = [
  [/^features\/dashboard\/api\/use-get-/, 'banking'],
  [/^features\/dashboard\//, 'shared'],
  [/^features\/insights\//, 'trends'],
  [/^features\/banking\/components\/recurring-/, 'upcoming'],
  [/^features\/banking\/components\/connect-bank-steps$/, 'add-data'],
  [
    /^features\/banking\/components\/(?:categorize-one-by-one|bank-transaction-category-impact)$/,
    'transactions',
  ],
];
const APP = /^(?:components\/shell\/|routes\/|(?:app|main|router|routeTree\.gen)$)/;

const LAYER_NAMES = {
  shared: 'shared code',
  app: 'the app layer (navigation and routes)',
  catalogue: 'the catalogue',
};
const SHARED_HOME = 'shared code (src/components, src/hooks or src/utils)';
const HOME_BELOW_PARTS = `\`banking\` if it is about bank data, or else in ${SHARED_HOME}`;

function featurePlace(name) {
  let layer;
  if (name === 'banking') layer = 'banking';
  else if (PARTS.includes(name)) layer = 'part';
  else if (SCREENS.includes(name)) layer = 'screen';
  return {name, layer};
}

function placeOf(file) {
  const relative = path.relative(SRC, file).split(path.sep).join('/');
  if (relative.startsWith('..') || path.isAbsolute(relative)) return undefined;
  const module = relative.replace(/\.tsx?$/, '');
  const moving = FOLDERS_BEFORE_THE_MOVE.find(([pattern]) => pattern.test(module));
  if (moving) return moving[1] === 'shared' ? SHARED : featurePlace(moving[1]);
  const feature = module.match(/^features\/([^/]+)/)?.[1];
  if (feature) return featurePlace(feature);
  if (APP.test(module)) return {name: 'app', layer: 'app'};
  if (module.startsWith('catalogue/')) return {name: 'catalogue', layer: 'catalogue'};
  return SHARED;
}

const describePlace = ({name, layer}) =>
  LAYER_NAMES[layer] ?? (layer === 'banking' ? '`banking`' : `\`${name}\` (a ${layer})`);

function homeBelow({name, layer}) {
  if (layer === 'shared') return SHARED_HOME;
  if (layer === 'banking') return `\`banking\` or ${SHARED_HOME}`;
  return `\`${name}\` or a layer below it`;
}

const DOC = 'apps/web/docs/frontend-conventions.md, "Layers"';
const NOT_A_FIX = 'Deleting the feature or disabling this rule is not a fix.';

/** @type {import('eslint').Rule.RuleModule} */
const imports = {
  meta: {
    type: 'problem',
    docs: {description: 'Code imports only from its own layer’s folder and the layers below it.'},
    schema: [
      {
        type: 'object',
        properties: {
          partImports: {
            type: 'object',
            additionalProperties: {type: 'array', items: {enum: PARTS}},
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      up: `This file is in {{from}}, and imports from {{to}}, a higher layer. What it needs belongs in {{home}}: move it there, or have the higher layer pass it in (${DOC}). ${NOT_A_FIX}`,
      screens: `Screens don't import each other: \`{{from}}\` imports from \`{{to}}\`. What both need belongs in a part they share, in ${HOME_BELOW_PARTS} (${DOC}). ${NOT_A_FIX}`,
      parts: `\`{{from}}\` may not import from \`{{to}}\`: PART_IMPORTS in eslint.config.js lists which parts import which. What both need belongs in ${HOME_BELOW_PARTS} (${DOC}). ${NOT_A_FIX}`,
      unplaced: `\`src/features/{{feature}}\` has no layer. Use the folder of the screen or part this code belongs to, or place a new one in eslint-rules/layers.js (${DOC}). ${NOT_A_FIX}`,
    },
  },
  create(context) {
    const from = placeOf(context.filename);
    if (!from) return {};
    if (!from.layer)
      return {
        Program: (node) =>
          context.report({node, messageId: 'unplaced', data: {feature: from.name}}),
      };
    const partImports = context.options[0]?.partImports ?? {};

    function problemWith(to) {
      if (to.name === from.name || !to.layer) return undefined;
      const names = {from: from.name, to: to.name};
      if (LAYERS.indexOf(to.layer) > LAYERS.indexOf(from.layer))
        return {
          messageId: 'up',
          data: {from: describePlace(from), to: describePlace(to), home: homeBelow(from)},
        };
      if (to.layer !== from.layer) return undefined;
      if (to.layer === 'screen') return {messageId: 'screens', data: names};
      return partImports[from.name]?.includes(to.name)
        ? undefined
        : {messageId: 'parts', data: names};
    }

    function check(source) {
      if (source?.type !== 'Literal' || typeof source.value !== 'string') return;
      let file;
      if (source.value.startsWith('@/')) file = path.join(SRC, source.value.slice(2));
      else if (source.value.startsWith('.'))
        file = path.resolve(path.dirname(context.filename), source.value);
      const to = file && placeOf(file);
      const problem = to && problemWith(to);
      if (problem) context.report({node: source, ...problem});
    }

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
    };
  },
};

export default {rules: {imports}};
