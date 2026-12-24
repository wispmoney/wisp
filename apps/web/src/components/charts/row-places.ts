export type RowRoom = {plot: number; line: number; labels: readonly number[]};

export const areClear = (placed: readonly {left: number; width: number}[], gap: number) =>
  placed.every(({left}, i) => i === 0 || left - placed[i - 1].left - placed[i - 1].width >= gap);
