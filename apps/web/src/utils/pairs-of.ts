export const pairsOf = <Item>(items: readonly Item[]) =>
  items
    .slice(1)
    .flatMap((item, index) => items.slice(index, index + 1).map((before) => ({before, item})));
