const widthOf = (element: Element) => element.getBoundingClientRect().width;

export const WIDEST_STAND_IN = 1.1;

export function lineFit(line: Element, tooWideBy = 1) {
  const room = widthOf(line) / widthOf(line.firstElementChild!);
  const least =
    parseFloat(getComputedStyle(line).getPropertyValue('--title-least-scale')) / tooWideBy;
  return {
    fits: room >= 1,
    staysOnLine: room >= least,
    scale: room < 1 && room >= least ? Math.floor(room * 1000) / 1000 : 1,
  };
}
