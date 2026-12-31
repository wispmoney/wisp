export function pairsOf<Item>(items: readonly Item[]) {
  const pairs: {before: Item; item: Item}[] = [];
  let last: {item: Item} | undefined;
  for (const item of items) {
    if (last) pairs.push({before: last.item, item});
    last = {item};
  }
  return pairs;
}
