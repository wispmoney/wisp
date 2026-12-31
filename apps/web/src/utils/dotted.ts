export const DOT = '\u00a0· ';

export const dotted = (parts: readonly (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(DOT);
