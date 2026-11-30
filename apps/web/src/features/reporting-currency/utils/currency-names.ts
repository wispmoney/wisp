const names = new Intl.DisplayNames(['en'], {type: 'currency', fallback: 'code'});

export function currencyName(code: string) {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

export function currencyLabel(code: string) {
  const name = currencyName(code);
  return name === code ? code : `${code} · ${name}`;
}

export function matchesCurrency(code: string, query: string) {
  const needle = query.trim().toLocaleLowerCase();
  return !needle || currencyLabel(code).toLocaleLowerCase().includes(needle);
}

export function missingAmountsLabel(count: number, currency: string) {
  return count === 1
    ? `1 transaction isn't included in ${currency} totals`
    : `${count.toLocaleString()} transactions aren't included in ${currency} totals`;
}
