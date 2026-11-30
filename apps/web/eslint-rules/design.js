/**
 * The web app's design-system lint rules (DESIGN.md, Enforcement).
 *
 * - design/tokens: components reach colours and sizes only through the theme's roles and scales. It
 *   reports raw colour literals and Tailwind arbitrary values for type, spacing, size, colour and
 *   radius in string literals, template literals and JSX attribute strings.
 * - design/exceptions is its own rule because a disable comment hides what the rule it names reports
 *   on its lines.
 */
import {readFileSync} from 'node:fs';

// A hex colour stands alone or sits in CSS punctuation (`[#fff]`, `1px #fff`, `(#fff,`, `1px_#fff`).
const HEX = /(?<=^|[\s[(,:_])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?=$|[\s\]),;/_])/gi;
// Words a colour follows in CSS shorthands: a length (`2px #000`) or a border style (`solid #000`).
const CSS_BEFORE_COLOUR =
  /(?:\d(?:px|r?em|%)|\b(?:solid|dashed|dotted|double|groove|ridge|inset|outset))\s$/i;
const COLOUR_FUNCTION = /\b(?:rgba?|hsla?|oklch)\(/gi;

// Attributes and properties whose `#…` value is a fragment or an id, never a colour.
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
// Parts of a value that come from the system or the device: a token (`var(--color-chart-1)`), a spacing step
// (`--spacing(4)`), a safe-area inset (`env(safe-area-inset-bottom)`) and the 1px hairline.
const SYSTEM_PARTS = /var\(--[\w-]+\)|--spacing\([\d.]+\)|env\([\w-]+\)|(?<![\d.])1px(?![a-z])/g;
// Absolute lengths are one-offs. Text-relative lengths (em, ch) also are, except on size utilities, where
// they size a column or a line to the text it holds (`w-[8em]`, `max-w-[60ch]`). Lengths relative to the
// viewport, the container or the parent (dvh, vw, %) have no scale step and pass.
// A unit ends at anything but a letter: `_` separates values inside a class (`rounded-[8px_8px_0_0]`).
const ABSOLUTE = /\d(?:px|rem|pt|pc|cm|mm|in|q)(?![a-z])/i;
const TEXT_RELATIVE = /\d(?:em|ch|ex|lh|rlh)(?![a-z])/i;
// `leading-[1.1]`, `font-[550]`: a bare number on a type utility is a one-off too.
const BARE_NUMBER = /^-?(?:\d*\.)?\d+$/;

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

/** Arbitrary-value classes in a string that the design system covers. */
function arbitraryClasses(text) {
  const found = [];
  for (const token of text.split(/\s+/)) {
    const match = utilityOf(token).match(/^([a-z][a-z0-9-]*)-\[(.+)\]$/);
    if (match && CHECKED_UTILITIES.has(match[1]) && isOneOff(match[1], match[2])) found.push(token);
  }
  return found;
}

function rawColours(text) {
  const found = [];
  for (const match of text.matchAll(HEX)) {
    // "Row #123": a number after a word is prose, not a colour. After a length or a border style it is a colour.
    const before = text.slice(0, match.index);
    if (/^#\d+$/.test(match[0]) && /[a-z]\s$/i.test(before) && !CSS_BEFORE_COLOUR.test(before))
      continue;
    found.push(match[0]);
  }
  for (const match of text.matchAll(COLOUR_FUNCTION)) found.push(match[0]);
  return found;
}

function keyOf(node) {
  // A template literal's text sits below the literal, and a JSX value below its braces (`href={`#${id}`}`).
  let value = node.type === 'TemplateElement' ? node.parent : node;
  if (value.parent?.type === 'JSXExpressionContainer') value = value.parent;
  const parent = value.parent;
  if (parent?.type === 'JSXAttribute') return parent.name.name;
  if (parent?.type === 'Property' && parent.value === value)
    return parent.key.name ?? parent.key.value;
  return undefined;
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
      arbitrary: "One-off value '{{value}}': use a scale value or a named token from index.css.",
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
  },
};

const TEXT_NOT_COLOUR = new Set([
  ...['xs', 'sm', 'base', 'lg', 'xl', ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${n}xl`)],
  ...['left', 'center', 'right', 'justify', 'start', 'end'],
  ...['wrap', 'nowrap', 'balance', 'pretty', 'ellipsis', 'clip'],
  ...readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
    .matchAll(/^\s*--text-([a-z-]+):/gm)
    .map((match) => match[1]),
]);

function isTextColour(utility) {
  // `text-sm/6` sets a line height with the size; `text-primary/90` an opacity with the colour.
  const match = utility.match(/^text-([^/]+)/);
  return !!match && !match[1].startsWith('[') && !TEXT_NOT_COLOUR.has(match[1]);
}

const GRADIENT = [
  /^bg-(?:gradient|linear|radial|conic)(?:-|$)/,
  /^bg-\[(?:image:)?(?:repeating-)?(?:linear|radial|conic)-gradient\(/,
  /^bg-\(image:/,
  /^\[background(?:-image)?:.*gradient\(/,
];

function destructiveFills(tokens) {
  return tokens
    .map(parseClass)
    .filter(({utility}) => utility === 'bg-destructive')
    .map(({variants}) => variants);
}

// A class under variants (`dark:`, `hover:`) sits on a fill whenever every variant of the fill is active too.
function onFill(token, fills) {
  const {variants} = parseClass(token);
  return fills.some((fill) => fill.every((variant) => variants.includes(variant)));
}

function destructiveTextIn(text) {
  const tokens = text.split(/\s+/);
  const fills = destructiveFills(tokens);
  return tokens.filter((token) => {
    const utility = utilityOf(token);
    return (
      isTextColour(utility) && utility !== 'text-destructive-foreground' && onFill(token, fills)
    );
  });
}

function bannedClasses(text) {
  const found = destructiveTextIn(text).map((token) => ['destructiveText', token]);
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

// One entry per way the expression can render, listing each class string in it with its node; a conditional's
// branches never render together, so each starts its own entry.
function stringsPerRender(node) {
  if (node.type === 'TemplateElement') return [[[node, node.value.cooked ?? node.value.raw]]];
  if (node.type === 'Literal') return [typeof node.value === 'string' ? [[node, node.value]] : []];
  if (node.type === 'ConditionalExpression')
    return [...stringsPerRender(node.consequent), ...stringsPerRender(node.alternate)];
  return Object.keys(node)
    .filter((key) => key !== 'parent')
    .flatMap((key) => (Array.isArray(node[key]) ? node[key] : [node[key]]))
    .filter((child) => child && typeof child.type === 'string')
    .map(stringsPerRender)
    .reduce(
      (sets, childSets) => sets.flatMap((set) => childSets.map((child) => [...set, ...child])),
      [[]],
    );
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
        "Focus ring '{{value}}': mark focus with an outline (`outline-2 outline-offset-2 outline-ring`).",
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
      JSXOpeningElement(node) {
        const className = node.attributes.find(
          (attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'className',
        );
        const byVariant = node.attributes.some(isDestructiveVariant);
        const found = new Map();
        for (const strings of className?.value ? stringsPerRender(className.value) : []) {
          // Each string's own check reports these already; skip them so each is reported once.
          const tokens = strings.flatMap(([string, text]) => {
            const reported = destructiveTextIn(text);
            return text
              .split(/\s+/)
              .filter((token) => !reported.includes(token))
              .map((token) => [string, token]);
          });
          // A plain element with the fill sets its label colour itself.
          const fills = destructiveFills(tokens.map(([, token]) => token));
          if (!byVariant && fills.length === 0) continue;
          for (const [string, token] of tokens) {
            const utility = utilityOf(token);
            const onClassFill = utility !== 'text-destructive-foreground' && onFill(token, fills);
            if (isTextColour(utility) && (byVariant || onClassFill))
              found.set(`${string.range}:${token}`, [string, token]);
          }
        }
        for (const [string, token] of found.values())
          context.report({node: string, messageId: 'destructiveText', data: {value: token}});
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

export default {rules: {tokens, exceptions, bans}};
