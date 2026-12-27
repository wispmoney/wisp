const RULES = new Intl.PluralRules('en', {type: 'ordinal'});
const SUFFIXES: Partial<Record<Intl.LDMLPluralRule, string>> = {one: 'st', two: 'nd', few: 'rd'};

export const ordinal = (day: number) => `${day}${SUFFIXES[RULES.select(day)] ?? 'th'}`;
