const STATES = {
  hover: 'hover',
  'focus-visible': 'focus',
  active: 'press',
  autofill: 'filled',
} as const;

function forcedSelector(selector: string) {
  let forced = selector;
  for (const [pseudo, state] of Object.entries(STATES))
    forced = forced.replace(new RegExp(`(?<!\\\\):${pseudo}\\b`, 'g'), `[data-force~="${state}"]`);
  return forced === selector ? undefined : forced;
}

type RuleList = {cssRules: CSSRuleList; insertRule: (rule: string, index: number) => number};

function forceIn(list: RuleList) {
  for (let index = list.cssRules.length - 1; index >= 0; index--) {
    const rule = list.cssRules[index];
    if (!rule) continue;
    if (rule instanceof CSSStyleRule) {
      const forced = forcedSelector(rule.selectorText);
      if (forced && rule.cssText.startsWith(rule.selectorText))
        list.insertRule(forced + rule.cssText.slice(rule.selectorText.length), index + 1);
    }
    if ('cssRules' in rule) forceIn(rule as unknown as RuleList);
  }
}

export function forceStates() {
  for (const sheet of document.styleSheets) forceIn(sheet);
}
