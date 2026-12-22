import type {Rule} from 'eslint';

export declare const SPEC_LINES: {max: number; skipBlankLines: boolean; skipComments: boolean};
export declare const SEED_IMPORTS: {patterns: Array<{group: string[]; message: string}>};

declare const plugin: {
  rules: {
    'release-in-finally': Rule.RuleModule;
    'count-after-toasts': Rule.RuleModule;
    'test-id': Rule.RuleModule;
    'toast-helper': Rule.RuleModule;
    'typed-mock': Rule.RuleModule;
    'mock-helper': Rule.RuleModule;
    'seeded-account': Rule.RuleModule;
    'max-checks': Rule.RuleModule;
  };
};
export default plugin;
