export type RowRoom = {plot: number; line: number; labels: readonly number[]};

export const areClear = (placed: readonly {left: number; width: number}[], gap: number) =>
  placed.every(({left}, i) => {
    const before = placed[i - 1];
    return !before || left - before.left - before.width >= gap;
  });
