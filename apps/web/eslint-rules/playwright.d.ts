import type {Rule} from 'eslint';

export declare const SPEC_LINES: {max: number; skipBlankLines: boolean; skipComments: boolean};

declare const plugin: {
  rules: {
    'release-in-finally': Rule.RuleModule;
    'count-after-toasts': Rule.RuleModule;
    'test-id': Rule.RuleModule;
    'toast-helper': Rule.RuleModule;
    'typed-mock': Rule.RuleModule;
  };
};
export default plugin;
