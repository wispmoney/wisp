type Labelled = {plot: number; labels: readonly number[]; gap: number};

export function barLabels({plot, labels, gap}: Labelled) {
  const slot = plot / labels.length;
  const last = labels.length - 1;
  const place = (index: number) => {
    const width = labels[index];
    const left = slot * (index + 0.5) - width / 2;
    return {index, left: Math.max(0, Math.min(left, plot - width))};
  };
  for (let every = 1; every <= last; every += 1) {
    const placed = labels.flatMap((_, index) =>
      (last - index) % every === 0 ? [place(index)] : [],
    );
    const clear = placed.every(
      ({left}, i) => i === 0 || left - placed[i - 1].left - labels[placed[i - 1].index] >= gap,
    );
    if (clear) return placed;
  }
  return labels.length === 0 ? [] : [place(last)];
}
