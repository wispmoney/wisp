export const countText = (count: number) => count.toLocaleString();

export const countLabel = (count: number, one: string, many = `${one}s`) =>
  `${countText(count)} ${count === 1 ? one : many}`;
