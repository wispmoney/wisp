export const onlyItem = <Item>(items: readonly Item[]) =>
  items.length === 1 ? items[0] : undefined;
