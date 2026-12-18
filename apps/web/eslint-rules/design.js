// design/exceptions is its own rule because a disable comment hides what the rule it names reports on its lines.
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

const INDEX_CSS = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const namesIn = (css, kind) =>
  new Set(
    css.matchAll(new RegExp(`^\\s*--${kind}-([a-z][a-z0-9-]*):`, 'gm')).map((match) => match[1]),
  );
// Wisp's design values sit in `@theme static`; every other colour, type style and corner belongs to screens that
// aren't rebuilt yet.
const DESIGN_VALUES = INDEX_CSS.slice(INDEX_CSS.indexOf('@theme static {')).split(/^}$/m)[0];
const older = (kind) => {
  const current = namesIn(DESIGN_VALUES, kind);
  return new Set([...namesIn(INDEX_CSS, kind)].filter((name) => !current.has(name)));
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
    docs: {description: 'Rebuilt components use only Wisp’s design values (DESIGN.md).'},
    schema: [],
    messages: {
      older:
        "'{{value}}' is an older value, kept for screens not rebuilt yet: use a design value from `@theme static` in index.css.",
    },
  },
  create(context) {
    function check(node, text) {
      for (const token of text.split(/\s+/))
        if (token && olderValue(utilityOf(token)))
          context.report({node, messageId: 'older', data: {value: token}});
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
  ...INDEX_CSS.matchAll(/^\s*--text-([a-z-]+):/gm).map((match) => match[1]),
]);

function isTextColour(utility) {
  // `text-sm/6` sets a line height with the size; `text-primary/90` an opacity with the colour.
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
        "Focus ring '{{value}}': mark focus with the named outline (`focus-visible:focus-outline`).",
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
        if (!node.attributes.some(isDestructiveVariant)) return;
        const className = node.attributes.find(
          (attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'className',
        );
        if (className?.value) checkTextColours(className.value);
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

export default {rules: {tokens, exceptions, bans, values}};
