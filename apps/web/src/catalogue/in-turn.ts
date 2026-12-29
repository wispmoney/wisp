export const inTurn = <Item>(items: readonly [Item, ...Item[]], index: number) =>
  items[index % items.length] ?? items[0];
