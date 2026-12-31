import type {Rule} from 'eslint';

declare const plugin: {
  rules: {
    tokens: Rule.RuleModule;
    exceptions: Rule.RuleModule;
    bans: Rule.RuleModule;
    values: Rule.RuleModule;
    restyle: Rule.RuleModule;
    scrollers: Rule.RuleModule;
    themes: Rule.RuleModule;
  };
};
export default plugin;
