const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export function matchesSearch(text: string, query: string) {
  return fold(text).includes(fold(query.trim()));
}

export const matchesWordStart = (text: string, query: string) =>
  ` ${fold(text)}`.includes(` ${fold(query.trim())}`);
