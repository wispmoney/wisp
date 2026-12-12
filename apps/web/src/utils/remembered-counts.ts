import {readKnownSizes, saveKnownSize} from './known-sizes';

/** How many rows each section of a page last held on this device, so loading can draw as many. */
export type RowCounts = Record<string, number>;

export function readRowCounts<T extends RowCounts>(page: string, first: T): T {
  const saved = readKnownSizes();
  const counts = Object.keys(first)
    .map((section) => [section, saved[`${page}.${section}`]] as const)
    .filter(([, count]) => Number.isSafeInteger(count) && count >= 0);
  return {...first, ...Object.fromEntries(counts)};
}

export function rememberRowCounts(page: string, counts: RowCounts) {
  Object.entries(counts).forEach(([section, count]) => saveKnownSize(`${page}.${section}`, count));
}
