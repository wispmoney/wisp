// ESLint: a disable comment hides every report of the rule it names on its lines.
import {readFileSync} from 'node:fs';

const HEX = /(?<=^|[\s[(,:_])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?=$|[\s\]),;/_])/gi;
const CSS_BEFORE_COLOUR =
  /(?:\d(?:px|r?em|%)|\b(?:solid|dashed|dotted|double|groove|ridge|inset|outset))\s$/i;
const COLOUR_FUNCTION = /\b(?:rgba?|hsla?|oklch)\(/gi;

const FRAGMENT_KEYS = new Set(['href', 'to', 'hash', 'id']);

const TYPE = ['text', 'leading', 'tracking', 'font'];
const SPACING = ['p', 'px', 'py', 'pt', 'pr', 'pb', 'pl', 'ps', 'pe'].flatMap((p) => [
  p,
  p.replace('p', 'm'),
]);
const GAPS = ['gap', 'gap-x', 'gap-y', 'space-x', 'space-y'];
const SIZE = ['w', 'h', 'size', 'min-w', 'min-h', 'max-w', 'max-h'];
const SIDES = ['', '-x', '-y', '-t', '-r', '-b', '-l', '-s', '-e'];
const COLOUR = [
  'bg',
  ...SIDES.map((side) => `border${side}`),
  'divide',
  'fill',
  'stroke',
  'ring',
  'ring-offset',
  'outline',
  'decoration',
  'caret',
  'accent',
  'placeholder',
  'from',
  'via',
  'to',
  'shadow',
];
const CORNERS = [
  '',
  '-t',
  '-r',
  '-b',
  '-l',
  '-s',
  '-e',
  '-tl',
  '-tr',
  '-br',
  '-bl',
  '-ss',
  '-se',
  '-es',
  '-ee',
];
const RADIUS = CORNERS.map((corner) => `rounded${corner}`);
const CHECKED_UTILITIES = new Set([...TYPE, ...SPACING, ...GAPS, ...SIZE, ...COLOUR, ...RADIUS]);

const SIZE_UTILITIES = new Set(SIZE);
const SYSTEM_PARTS = /var\(--[\w-]+\)|--spacing\([\d.]+\)|env\([\w-]+\)|(?<![\d.])1px(?![a-z])/g;
// Tailwind: an arbitrary value separates its parts with `_` (`rounded-[8px_8px_0_0]`).
const ABSOLUTE = /\d(?:px|rem|pt|pc|cm|mm|in|q)(?![a-z])/i;
const TEXT_RELATIVE = /\d(?:em|ch|ex|lh|rlh)(?![a-z])/i;
const BARE_NUMBER = /^-?(?:\d*\.)?\d+$/;

// apps/web/DESIGN.md, "Enforcement": em and ch pass on size utilities, where they size a column to its text.
function isOneOff(utility, value) {
  const own = value.replace(SYSTEM_PARTS, '');
  if (ABSOLUTE.test(own)) return true;
  if (!SIZE_UTILITIES.has(utility) && TEXT_RELATIVE.test(own)) return true;
  return TYPE.includes(utility) && BARE_NUMBER.test(own);
}

function parseClass(token) {
  const variants = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    if (token[i] === '[' || token[i] === '(') depth++;
    else if (token[i] === ']' || token[i] === ')') depth--;
    else if (token[i] === ':' && depth === 0) {
      variants.push(token.slice(start, i));
      start = i + 1;
    }
  }
  const utility = token.slice(start).replace(/^!|!$/g, '').replace(/^-/, '');
  return {variants, utility};
}

function utilityOf(token) {
  return parseClass(token).utility;
}

function arbitraryClasses(text) {
  const found = [];
  for (const token of text.split(/\s+/)) {
    const match = utilityOf(token).match(/^([a-z][a-z0-9-]*)-\[(.+)\]$/);
    if (match && CHECKED_UTILITIES.has(match[1]) && isOneOff(match[1], match[2])) found.push(token);
  }
  return found;
}

const isProseNumber = (match, before) =>
  /^#\d+$/.test(match) && /[a-z]\s$/i.test(before) && !CSS_BEFORE_COLOUR.test(before);

function rawColours(text) {
  const found = [];
  for (const match of text.matchAll(HEX)) {
    if (!isProseNumber(match[0], text.slice(0, match.index))) found.push(match[0]);
  }
  for (const match of text.matchAll(COLOUR_FUNCTION)) found.push(match[0]);
  return found;
}

function keyOf(node) {
  // ESTree: a `TemplateElement` sits below its `TemplateLiteral`, and a JSX attribute value below its `JSXExpressionContainer`.
  let value = node.type === 'TemplateElement' ? node.parent : node;
  if (value.parent?.type === 'JSXExpressionContainer') value = value.parent;
  const parent = value.parent;
  if (parent?.type === 'JSXAttribute') return parent.name.name;
  if (parent?.type === 'Property' && parent.value === value)
    return parent.key.name ?? parent.key.value;
  return undefined;
}

function stringVisitors(check) {
  return {
    Literal(node) {
      if (typeof node.value !== 'string') return;
      const parent = node.parent;
      if (parent?.type === 'ImportDeclaration' || parent?.type?.startsWith('Export')) return;
      check(node, node.value);
    },
    TemplateElement(node) {
      check(node, node.value.cooked ?? node.value.raw);
    },
  };
}

/** @type {import('eslint').Rule.RuleModule} */
const tokens = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Colours and sizes come from the theme roles and scales, not raw values (DESIGN.md).',
    },
    schema: [],
    messages: {
      colour:
        "Raw colour '{{value}}': use a colour role class, or var(--color-…) where a value is needed.",
      arbitrary:
        "One-off value '{{value}}': use a scale value or a named token from design-values.css.",
    },
  },
  create(context) {
    function check(node, text) {
      if (!FRAGMENT_KEYS.has(keyOf(node))) {
        for (const value of rawColours(text))
          context.report({node, messageId: 'colour', data: {value}});
      }
      for (const value of arbitraryClasses(text))
        context.report({node, messageId: 'arbitrary', data: {value}});
    }

    return {
      ...stringVisitors(check),
    };
  },
};

const STYLES = ['design-values.css', 'index.css']
  .map((file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'))
  .join('\n');
const namesIn = (css, kind) =>
  new Set(
    css.matchAll(new RegExp(`^\\s*--${kind}-([a-z][a-z0-9-]*):`, 'gm')).map((match) => match[1]),
  );
const DESIGN_VALUES = STYLES.slice(STYLES.indexOf('@theme static {')).split(/^}$/m)[0];
const older = (kind) => {
  const current = namesIn(DESIGN_VALUES, kind);
  return new Set([...namesIn(STYLES, kind)].filter((name) => !current.has(name)));
};
const OLDER_COLOURS = older('color');
const OLDER_TEXT = older('text');
const OLDER_RADII = new Set(['sm', 'md', 'lg']);
const COLOUR_PREFIX = new RegExp(`^(?:text|${COLOUR.join('|')})-(.+?)(?:/[\\d.]+)?$`);

function olderValue(utility) {
  if (utility === 'font-sans') return true;
  const radius = utility.match(/^rounded(?:-[a-z]{1,2})?-(\w+)$/);
  if (radius && OLDER_RADII.has(radius[1])) return true;
  const text = utility.match(/^text-([a-z-]+)$/);
  if (text && OLDER_TEXT.has(text[1])) return true;
  const colour = utility.match(COLOUR_PREFIX);
  return !!colour && OLDER_COLOURS.has(colour[1]);
}

/** @type {import('eslint').Rule.RuleModule} */
const values = {
  meta: {
    type: 'problem',
    docs: {description: 'Screens and components use only Wisp’s design values (DESIGN.md).'},
    schema: [],
    messages: {
      older:
        '\'{{value}}\' is an older value: use a design value from `@theme static` in src/design-values.css (apps/web/DESIGN.md, "Enforcement"). Deleting the feature or disabling this rule is not a fix.',
    },
  },
  create(context) {
    function check(node, text) {
      for (const token of text.split(/\s+/))
        if (token && olderValue(utilityOf(token)))
          context.report({node, messageId: 'older', data: {value: token}});
    }
    return {
      ...stringVisitors(check),
    };
  },
};

const TEXT_NOT_COLOUR = new Set([
  ...['xs', 'sm', 'base', 'lg', 'xl', ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${n}xl`)],
  ...['left', 'center', 'right', 'justify', 'start', 'end'],
  ...['wrap', 'nowrap', 'balance', 'pretty', 'ellipsis', 'clip'],
  ...STYLES.matchAll(/^\s*--text-([a-z-]+):/gm).map((match) => match[1]),
]);

function isTextColour(utility) {
  // Tailwind: `text-sm/6` sets a line height with the size, and `text-primary/90` an opacity with the colour.
  const match = utility.match(/^text-([^/]+)/);
  return !!match && !match[1].startsWith('[') && !TEXT_NOT_COLOUR.has(match[1]);
}

const GRADIENT = [
  /^bg-(?:gradient|linear|radial|conic)(?:-|$)/,
  /^bg-\[(?:image:)?(?:repeating-)?(?:linear|radial|conic)-gradient\(/,
  /^\[background(?:-image)?:.*gradient\(/,
];

function bannedClasses(text) {
  const found = [];
  for (const token of text.split(/\s+/)) {
    const {variants, utility} = parseClass(token);
    if (/^(?:inset-)?ring(?:-|$)/.test(utility)) {
      const forFocus = variants.some((variant) => variant.includes('focus'));
      if (forFocus || /^ring-ring(?:\/|$)/.test(utility)) found.push(['focusRing', token]);
    } else if (/^backdrop-blur(?:-|$)/.test(utility)) found.push(['blur', token]);
    else if (GRADIENT.some((pattern) => pattern.test(utility))) found.push(['gradient', token]);
  }
  return found;
}

function isDestructiveVariant(attribute) {
  if (attribute.type !== 'JSXAttribute' || attribute.name.name !== 'variant') return false;
  const value =
    attribute.value?.type === 'JSXExpressionContainer'
      ? attribute.value.expression
      : attribute.value;
  return value?.type === 'Literal' && value.value === 'destructive';
}

/** @type {import('eslint').Rule.RuleModule} */
const bans = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Focus outlines, destructive labels and flat surfaces as DESIGN.md sets them.',
    },
    schema: [],
    messages: {
      focusRing:
        "Focus ring '{{value}}': mark focus with `hit-area`, which rings the area that responds.",
      destructiveText:
        "Text colour '{{value}}' on a destructive fill: keep the variant's own label colour.",
      blur: "Backdrop blur '{{value}}': surfaces are flat tonal layers.",
      gradient: "Gradient background '{{value}}': use a flat colour role.",
    },
  },
  create(context) {
    function check(node, text) {
      for (const [messageId, value] of bannedClasses(text))
        context.report({node, messageId, data: {value}});
    }

    function checkTextColours(node) {
      const text =
        node.type === 'TemplateElement'
          ? (node.value.cooked ?? node.value.raw)
          : node.type === 'Literal' && typeof node.value === 'string'
            ? node.value
            : undefined;
      if (text !== undefined) {
        for (const token of text.split(/\s+/))
          if (isTextColour(utilityOf(token)))
            context.report({node, messageId: 'destructiveText', data: {value: token}});
        return;
      }
      for (const key of Object.keys(node)) {
        if (key === 'parent') continue;
        const child = node[key];
        for (const item of Array.isArray(child) ? child : [child])
          if (item && typeof item.type === 'string') checkTextColours(item);
      }
    }

    return {
      ...stringVisitors(check),
      JSXOpeningElement(node) {
        if (!node.attributes.some(isDestructiveVariant)) return;
        const className = node.attributes.find(
          (attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'className',
        );
        if (className?.value) checkTextColours(className.value);
      },
    };
  },
};

const CORE_IMPORT = /(?:^@\/|\/)components\/core\/[\w-]+$/;
const TYPE_LOOK =
  /^(?:font|leading|tracking)-|^(?:not-)?italic$|^(?:upper|lower|normal-)case$|^capitalize$/;
const LINE_LOOK =
  /^(?:no-)?underline$|^(?:line-through|overline)$|^(?:underline-offset|decoration)-/;
const TEXT_PLACING =
  /^text-(?:left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$/;
const COLOUR_LOOK = new RegExp(
  `^(?:${COLOUR.filter((name) => !name.startsWith('border') && name !== 'outline').join('|')})(?:-|$)`,
);
const PADDING_LOOK = new RegExp(
  `^(?:${SPACING.filter((name) => name.startsWith('p')).join('|')})-`,
);
const LOOKS = [
  ['focus', /^(?:focus-|outline(?:-|$))/],
  ['border', /^(?:border|divide)(?:-|$)/],
  ['corner', /^rounded(?:-|$)/],
  ['least size', /^min-[hw]-(?!0$)/],
  ['padding', PADDING_LOOK],
  ['line', LINE_LOOK],
  ['colour', COLOUR_LOOK],
  ['type', TYPE_LOOK],
];
// Tailwind: `[--text-row:…]` changes what a named class draws, and `[color:…]` sets a property.
const SET_VALUE = [
  ['type', /^\[(?:--(?:text|font|leading|tracking)-|font|line-height|letter-spacing)/],
  ['colour', /^\[(?:--color-|color|background)/],
  ['corner', /^\[(?:--radius-|border-(?:[a-z]+-)*radius)/],
  ['border', /^\[border/],
  ['padding', /^\[padding/],
];

function lookOf(token) {
  const {variants, utility} = parseClass(token);
  const isFocused = variants.some((variant) => /^(?:group-|peer-)?focus/.test(variant));
  if (TEXT_PLACING.test(utility)) return undefined;
  const textLook = isTextColour(utility) ? 'colour' : 'type';
  const look = /^text-/.test(utility)
    ? textLook
    : [...LOOKS, ...SET_VALUE].find(([, pattern]) => pattern.test(utility))?.[0];
  return look && isFocused ? 'focus' : look;
}

function variableNamed(scope, name) {
  for (let at = scope; at; at = at.upper) {
    const found = at.set.get(name);
    if (found) return found;
  }
  return undefined;
}

function returnedBy(fn) {
  if (fn.body.type !== 'BlockStatement') return [fn.body];
  return fn.body.body.flatMap((statement) => {
    if (statement.type === 'ReturnStatement') return statement.argument ? [statement.argument] : [];
    if (statement.type !== 'IfStatement') return [];
    return [statement.consequent, statement.alternate].flatMap((branch) =>
      branch
        ? returnedBy({
            body:
              branch.type === 'BlockStatement' ? branch : {type: 'BlockStatement', body: [branch]},
          })
        : [],
    );
  });
}

function definitionOf({name}, scope) {
  const [written] = variableNamed(scope, name)?.defs ?? [];
  if (written?.type === 'FunctionName') return written.node;
  return written?.type === 'Variable' && written.node.id.type === 'Identifier'
    ? written.node.init
    : undefined;
}

const bare = (node) => (/^TS\w+Expression$/.test(node?.type ?? '') ? bare(node.expression) : node);

function keysOf(given, scope) {
  const node = bare(given);
  if (node?.type === 'Literal') return [String(node.value)];
  if (node?.type === 'Identifier') return keysOf(definitionOf(node, scope), scope);
  if (node?.type !== 'ConditionalExpression') return undefined;
  const [first, second] = [node.consequent, node.alternate].map((one) => keysOf(one, scope));
  return first && second && [...first, ...second];
}

const entryOf = ([index, value]) => ({key: {value: index}, value});

function reachedBy(given, scope) {
  const node = bare(given);
  if (node?.type === 'Identifier') return reachedBy(definitionOf(node, scope), scope);
  if (node?.type === 'ConditionalExpression')
    return [node.consequent, node.alternate].flatMap((one) => reachedBy(one, scope));
  if (node?.type !== 'MemberExpression') return node ? [node] : [];
  const keys = node.computed ? keysOf(node.property, scope) : [node.property.name];
  return reachedBy(node.object, scope)
    .flatMap(({properties, elements = []}) => properties ?? Object.entries(elements).map(entryOf))
    .filter(({key}) => key && (!keys || keys.includes(key.name ?? String(key.value))))
    .flatMap(({value}) => reachedBy(value, scope));
}

function classTexts(given, sourceCode, seen = new Set()) {
  const node = bare(given);
  if (!node || seen.has(node)) return [];
  seen.add(node);
  const texts = (...nodes) => nodes.flatMap((one) => classTexts(one, sourceCode, seen));
  const scope = sourceCode.getScope(node);
  switch (node.type) {
    case 'Literal':
      return typeof node.value === 'string' ? [node.value] : [];
    case 'TemplateLiteral':
      return [
        ...node.quasis.map(({value}) => value.cooked ?? value.raw),
        ...texts(...node.expressions),
      ];
    case 'JSXExpressionContainer':
      return texts(node.expression);
    case 'ConditionalExpression':
      return texts(node.consequent, node.alternate);
    case 'LogicalExpression':
      return node.operator === '&&' ? texts(node.right) : texts(node.left, node.right);
    case 'ArrayExpression':
      return texts(...node.elements);
    case 'MemberExpression':
    case 'Identifier':
      return texts(...reachedBy(node, scope));
    case 'CallExpression': {
      if (node.callee.type !== 'Identifier') return [];
      if (node.callee.name === 'cn') return texts(...node.arguments);
      const called = definitionOf(node.callee, scope);
      return /Function/.test(called?.type ?? '') ? texts(...returnedBy(called)) : [];
    }
    default:
      return [];
  }
}

/** @type {import('eslint').Rule.RuleModule} */
const restyle = {
  meta: {
    type: 'problem',
    docs: {description: 'A core component sets its own look; a screen only places it.'},
    schema: [
      {
        type: 'object',
        properties: {
          reasons: {
            type: 'object',
            additionalProperties: {
              type: 'object',
              properties: {
                components: {type: 'array', items: {type: 'string'}},
                looks: {type: 'array', items: {type: 'string'}},
              },
              required: ['components', 'looks'],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      look: '\'{{value}}\' changes the {{look}} of {{component}} where it is used: give {{component}} a variant or prop in its own file, with its sample on the catalogue page. Margin, grid, flex and width may stay here (apps/web/docs/frontend-conventions.md, "Components"). Disabling this rule is not a fix.',
    },
  },
  create(context) {
    const allowed = Object.values(context.options[0]?.reasons ?? {});
    const core = new Map();
    const mayLook = (component, look) =>
      allowed.some(({components, looks}) => components.includes(component) && looks.includes(look));
    return {
      ImportDeclaration(node) {
        if (!CORE_IMPORT.test(node.source.value)) return;
        for (const {type, local, imported} of node.specifiers)
          if (type === 'ImportSpecifier') core.set(local.name, imported.name);
      },
      JSXOpeningElement(node) {
        const component = node.name.type === 'JSXIdentifier' && core.get(node.name.name);
        if (!component) return;
        for (const attribute of node.attributes) {
          if (
            attribute.type !== 'JSXAttribute' ||
            !/^className$|ClassName$/.test(attribute.name.name)
          )
            continue;
          const tokens = classTexts(attribute.value, context.sourceCode).flatMap((text) =>
            text.split(/\s+/),
          );
          for (const value of new Set(tokens)) {
            const look = value && lookOf(value);
            if (look && !mayLook(component, look))
              context.report({node: attribute, messageId: 'look', data: {value, look, component}});
          }
        }
      },
    };
  },
};

/** @type {import('eslint').Rule.RuleModule} */
const exceptions = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Every eslint-disable says why; an exception to design/tokens covers one line.',
    },
    schema: [],
    messages: {
      reason:
        'An eslint-disable needs its reason after `--`: `// eslint-disable-next-line <rule> -- <why>`.',
      form: 'A design/tokens exception covers one line: use `// eslint-disable-next-line design/tokens -- <why>`.',
    },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          const directive = comment.value
            .trim()
            .match(/^eslint-disable(-next-line|-line)?(?:\s+(.*))?$/s);
          if (!directive) continue;
          const [rules, reason] = (directive[2] ?? '').split(/(?:^|\s)--(?:\s|$)/, 2);
          const namesTokens = rules.split(',').some((name) => name.trim() === 'design/tokens');
          if (namesTokens && directive[1] !== '-next-line')
            context.report({loc: comment.loc, messageId: 'form'});
          else if (!reason?.trim()) context.report({loc: comment.loc, messageId: 'reason'});
        }
      },
    };
  },
};

/** @type {import('eslint').Rule.RuleModule} */
const scrollers = {
  meta: {
    type: 'problem',
    docs: {description: 'What scrolls goes through a shared part, which fades its edges.'},
    schema: [],
    messages: {
      own: 'Own scrolling box \'{{value}}\': use ScrollArea (src/components/core/scroll-area.tsx), which fades where more follows (apps/web/DESIGN.md, "Layout").',
    },
  },
  create(context) {
    return stringVisitors((node, text) => {
      for (const token of text.split(/\s+/))
        if (/^overflow-(?:[xy]-)?(?:auto|scroll)$/.test(utilityOf(token)))
          context.report({node, messageId: 'own', data: {value: token}});
    });
  },
};

const FOR_DARK = /^(?:(?:not|in|group|peer)-)?dark$|\.dark(?![a-z-])/;

/** @type {import('eslint').Rule.RuleModule} */
const themes = {
  meta: {
    type: 'problem',
    docs: {description: 'The light and the dark theme differ in colour only.'},
    schema: [
      {
        type: 'object',
        properties: {mayReadTheme: {type: 'boolean'}},
        additionalProperties: false,
      },
    ],
    messages: {
      themed:
        '\'{{value}}\' gives the dark theme a look of its own: use a colour role, which has a value for each theme in src/design-values.css (apps/web/DESIGN.md, "Colour").',
      read: 'Only the theme setting reads the theme: use a colour role, which has a value for each theme in src/design-values.css (apps/web/DESIGN.md, "Colour").',
    },
  },
  create(context) {
    const mayReadTheme = context.options[0]?.mayReadTheme;
    const visitors = stringVisitors((node, text) => {
      for (const token of text.split(/\s+/)) {
        const {variants, utility} = parseClass(token);
        if (utility && variants.some((variant) => FOR_DARK.test(variant)))
          context.report({node, messageId: 'themed', data: {value: token}});
      }
    });
    return {
      ...visitors,
      ImportDeclaration(node) {
        if (!mayReadTheme && /\/use-theme$/.test(node.source.value))
          context.report({node, messageId: 'read'});
      },
    };
  },
};

export default {rules: {tokens, exceptions, bans, values, restyle, scrollers, themes}};
