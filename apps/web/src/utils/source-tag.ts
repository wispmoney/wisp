import {z} from 'zod';

// TanStack Router: parses a search value that looks like a number or boolean as one.
const tagValue = z.union([z.string(), z.number(), z.boolean()]).optional().catch(undefined);

export const sourceTagSearch = {ref: tagValue, referrer: tagValue};

type TagValue = string | number | boolean;
export type SourceTagSearch = {ref?: TagValue; referrer?: TagValue};

export const sourceTagOf = (search: unknown): SourceTagSearch => {
  const parsed = z.object(sourceTagSearch).safeParse(search);
  if (!parsed.success) return {};
  return Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined));
};
