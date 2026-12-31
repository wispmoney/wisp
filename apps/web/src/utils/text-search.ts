export const folded = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export function matchesSearch(text: string, query: string) {
  return folded(text).includes(folded(query.trim()));
}

export const matchesWordStart = (text: string, query: string) =>
  ` ${folded(text)}`.includes(` ${folded(query.trim())}`);
