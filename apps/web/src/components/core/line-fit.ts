const widthOf = (element: Element) => element.getBoundingClientRect().width;

export function lineFit(line: Element) {
  const room = widthOf(line) / widthOf(line.children[0]);
  const least = parseFloat(getComputedStyle(line).getPropertyValue('--title-least-scale'));
  return {
    fits: room >= 1,
    scale: room < 1 && room >= least ? Math.floor(room * 1000) / 1000 : 1,
  };
}
