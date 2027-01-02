import {z} from 'zod';

type TagValue = string | number | boolean;

// TanStack Router: reads a search value that looks like a number or boolean as one, and writes a string that looks
// like one in quotes.
function asAddressValue(tag: TagValue): TagValue {
  if (tag === 'true' || tag === 'false') return tag === 'true';
  return String(Number(tag)) === tag && tag !== 'NaN' ? Number(tag) : tag;
}

const tagValue = z
  .union([z.string(), z.number(), z.boolean()])
  .transform(asAddressValue)
  .optional()
  .catch(undefined);

export const sourceTagSearch = {ref: tagValue, referrer: tagValue};

export type SourceTagSearch = {ref?: TagValue; referrer?: TagValue};

export const sourceTagOf = (search: unknown): SourceTagSearch => {
  const parsed = z.object(sourceTagSearch).safeParse(search);
  if (!parsed.success) return {};
  return Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined));
};
