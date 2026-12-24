import {z} from 'zod';

// TanStack Router: parses a search value that looks like a number or boolean as one.
export const sourceTagSearch = {
  ref: z.union([z.string(), z.number(), z.boolean()]).optional().catch(undefined),
};

export type SourceTagSearch = {ref?: string | number | boolean};

export const sourceTagOf = (search: unknown): SourceTagSearch => {
  const parsed = z.object(sourceTagSearch).safeParse(search);
  return parsed.success && parsed.data.ref !== undefined ? {ref: parsed.data.ref} : {};
};
