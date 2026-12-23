function mark(name: string) {
  let holders = 0;
  const change = (by: 1 | -1) => {
    holders += by;
    document.documentElement.toggleAttribute(name, holders > 0);
  };
  return () => {
    change(1);
    return () => change(-1);
  };
}

export const marksLayerOpen = mark('data-layer-open');
export const marksSelecting = mark('data-selecting');
