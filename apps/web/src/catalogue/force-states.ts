const STATES = {hover: 'hover', 'focus-visible': 'focus', active: 'press'} as const;

/** The forced copy of a selector: `:hover` holds on an element marked `data-force="hover"`, and so on. */
export function forcedSelector(selector: string) {
  let forced = selector;
  for (const [pseudo, state] of Object.entries(STATES))
    forced = forced.replace(new RegExp(`(?<!\\\\):${pseudo}\\b`, 'g'), `[data-force~="${state}"]`);
  return forced === selector ? undefined : forced;
}

type RuleList = {cssRules: CSSRuleList; insertRule: (rule: string, index: number) => number};

function forceIn(list: RuleList) {
  for (let index = list.cssRules.length - 1; index >= 0; index--) {
    const rule = list.cssRules[index];
    if (rule instanceof CSSStyleRule) {
      const forced = forcedSelector(rule.selectorText);
      if (forced && rule.cssText.startsWith(rule.selectorText))
        list.insertRule(forced + rule.cssText.slice(rule.selectorText.length), index + 1);
    }
    if ('cssRules' in rule) forceIn(rule as unknown as RuleList);
  }
}

/**
 * Lets the catalogue show hover, focus and pressed states side by side: every rule for one of those states gets a twin
 * that also applies to an element marked with `data-force`.
 */
export function forceStates() {
  for (const sheet of document.styleSheets) forceIn(sheet);
}
