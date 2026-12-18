import {z} from 'zod';

/**
 * The router parses a value that looks like a number or boolean as one, so it is kept as parsed to be
 * written back the same.
 */
export const sourceTagSearch = {
  ref: z.union([z.string(), z.number(), z.boolean()]).optional().catch(undefined),
};

type SourceTagSearch = {ref?: string | number | boolean};

export const sourceTagOf = (search: unknown): SourceTagSearch => {
  const parsed = z.object(sourceTagSearch).safeParse(search);
  return parsed.success && parsed.data.ref !== undefined ? {ref: parsed.data.ref} : {};
};
