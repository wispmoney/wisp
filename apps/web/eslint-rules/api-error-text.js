import tsParser from '@typescript-eslint/parser';
import {readFileSync, readdirSync} from 'node:fs';

const CONTRACTS = new URL('../../../packages/contracts/src/', import.meta.url);
const ERROR_TEXT_SOURCE = /(?:ERROR_COPY|ERROR_MESSAGES|REFUSAL_COPY|Message|Copy)$/;
const WHOLE_TEXT = /\S\s\S+\s\S/;

const comparable = (text) => text.replace(/\s+/g, ' ').trim().replace(/\.$/, '');

function* textsIn(node) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) yield* textsIn(child);
    return;
  }
  if (node.type === 'Literal' && typeof node.value === 'string' && WHOLE_TEXT.test(node.value))
    yield comparable(node.value);
  for (const [key, child] of Object.entries(node)) if (key !== 'parent') yield* textsIn(child);
}

function apiErrorTexts() {
  const texts = new Set();
  for (const file of readdirSync(CONTRACTS).filter((name) => name.endsWith('.ts'))) {
    const {body} = tsParser.parse(readFileSync(new URL(file, CONTRACTS), 'utf8'));
    for (const statement of body) {
      const declaration = statement.declaration ?? statement;
      for (const {id, init, body: functionBody} of declaration.declarations ?? [declaration])
        if (id && ERROR_TEXT_SOURCE.test(id.name))
          for (const text of textsIn(init ?? functionBody)) texts.add(text);
    }
  }
  return [...texts];
}

let known;

/** @type {import('eslint').Rule.RuleModule} */
const fromContracts = {
  meta: {
    type: 'problem',
    docs: {description: "An API error's text comes from @wisp/contracts, by its code."},
    schema: [
      {
        type: 'object',
        properties: {reasons: {type: 'object', additionalProperties: {type: 'array'}}},
        additionalProperties: false,
      },
    ],
    messages: {
      copied:
        '"{{text}}" is an API error\'s text: take it from @wisp/contracts by the error\'s code (docs/wording.md, "API errors: two audiences").',
    },
  },
  create(context) {
    known ??= apiErrorTexts();
    const allowed = Object.values(context.options[0]?.reasons ?? {})
      .flat()
      .map(comparable);
    const refused = known.filter((errorText) => !allowed.includes(errorText));
    const check = (node, value) => {
      const written = comparable(value);
      const text = refused.find((errorText) => `${written}.`.includes(`${errorText}.`));
      if (text) context.report({node, messageId: 'copied', data: {text}});
    };
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
      JSXText(node) {
        check(node, node.value);
      },
    };
  },
};

export default {rules: {'from-contracts': fromContracts}};
