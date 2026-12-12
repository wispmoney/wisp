import type {Rule} from 'eslint';

declare const plugin: {
  rules: {'release-in-finally': Rule.RuleModule; 'count-after-toasts': Rule.RuleModule};
};
export default plugin;
