import {z} from 'zod';

/**
 * The `?ref=` a visitor arrived with, kept in the address from page to page until sign-up reads it. The router parses
 * a value that looks like a number or boolean as one, so it is kept as parsed to be written back the same.
 */
export const sourceTagSearch = {
  ref: z.union([z.string(), z.number(), z.boolean()]).optional().catch(undefined),
};

export type SourceTagSearch = {ref?: string | number | boolean};

/** The source tag of a search, to carry to the next auth page. */
export const sourceTagOf = (search: unknown): SourceTagSearch => {
  const parsed = z.object(sourceTagSearch).safeParse(search);
  return parsed.success && parsed.data.ref !== undefined ? {ref: parsed.data.ref} : {};
};
