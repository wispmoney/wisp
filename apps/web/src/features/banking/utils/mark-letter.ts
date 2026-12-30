const LETTER = /[\p{L}\p{N}]\p{M}*/u;

export function markLetter(name: string): string | null {
  const [first] = name.normalize('NFC').match(LETTER) ?? [];
  return first?.toLocaleUpperCase().match(LETTER)?.[0] ?? null;
}

export const bankInitials = (name: string): string | null =>
  name
    .split(/\s+/)
    .flatMap((word) => markLetter(word) ?? [])
    .slice(0, 2)
    .join('') || null;
