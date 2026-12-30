export type ChipLabel = {label: string; full: string};

export const oneLabel = (label: string): ChipLabel => ({label, full: label});

export function severalLabel(
  names: string[],
  count: number,
  [singular, plural]: [string, string],
): ChipLabel {
  const [first, ...rest] = names;
  if (!first || names.length < count)
    return oneLabel(count === 1 ? `One ${singular}` : `${count} ${plural}`);
  return {
    label: rest.length > 0 ? `${first} +${rest.length}` : first,
    full: names.join(', '),
  };
}

export const accountsLabel = (chosen: string[], accounts: readonly {id: string; name: string}[]) =>
  severalLabel(
    accounts.filter(({id}) => chosen.includes(id)).map(({name}) => name),
    chosen.length,
    ['bank account', 'bank accounts'],
  );
