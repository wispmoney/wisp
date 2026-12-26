export function markLetter(name: string): string | null {
  const [first] = name.normalize('NFC').match(/[\p{L}\p{N}]/u) ?? [];
  return first ? Array.from(first.toLocaleUpperCase())[0] : null;
}
