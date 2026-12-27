export function lacksRateFor(currencies: string[]) {
  const all = [...new Set(currencies)].join(' and ');
  return `because an exchange rate${all && ` for ${all}`} is missing`;
}

export const noTotal = (reason: string) => `No total, ${reason}`;
