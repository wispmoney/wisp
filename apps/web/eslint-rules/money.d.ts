import type {Rule} from 'eslint';

declare const plugin: {
  rules: {formatters: Rule.RuleModule; 'personal-text': Rule.RuleModule};
};
export default plugin;
