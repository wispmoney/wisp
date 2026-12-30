import {hasKeyboard, spaceBelowView} from '@/hooks/use-height-above-keyboard';
import {focusedTextField} from '@/utils/focused-text-field';

const LIFT = '--notice-over-layer';
const WAITS = 'data-waits-for-room';
const BUTTONS = '[data-layer-buttons], [data-variant="primary"], [data-variant="negative"]';

type Box = {left: number; right: number; top: number; bottom: number};

const buttonsIn = (layer: HTMLElement) => [...layer.querySelectorAll<HTMLElement>(BUTTONS)];

const fieldTypedIn = (layer: HTMLElement) => {
  const field = focusedTextField(layer);
  return field ? [field] : [];
};

const moveSinceRest = (layer: HTMLElement) =>
  layer.matches('[data-from-below]') ? layer.getBoundingClientRect().top - layer.offsetTop : 0;

function boxAtRest(part: HTMLElement, move: number): Box {
  const {left, right, top, bottom} = part.getBoundingClientRect();
  return {left, right, top: top - move, bottom: bottom - move};
}

function bottomClearOf(boxes: Box[], notice: Box, gap: number) {
  const height = notice.bottom - notice.top;
  return boxes
    .filter(
      ({left, right, top, bottom}) => bottom > top && left < notice.right && right > notice.left,
    )
    .sort((a, b) => b.bottom - a.bottom)
    .reduce(
      (lowest, {top, bottom}) =>
        top < lowest + gap && bottom > lowest - height ? top - gap : lowest,
      notice.bottom,
    );
}

function place(notices: HTMLElement, layers: readonly HTMLElement[]): boolean {
  notices.style.removeProperty(LIFT);
  const notice = notices.getBoundingClientRect();
  const {marginTop} = getComputedStyle(notices);
  const gap = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--spacing-dock-gap'),
  );
  const viewTop = hasKeyboard() ? window.visualViewport!.offsetTop : 0;
  const highest = viewTop + parseFloat(marginTop) + notice.height;

  const placed = layers.map((layer) => {
    const move = moveSinceRest(layer);
    return {
      sheet: boxAtRest(layer, move),
      buttons: buttonsIn(layer).map((button) => boxAtRest(button, move)),
      fields: fieldTypedIn(layer).map((field) => boxAtRest(field, move)),
    };
  });
  const aboveSheets = bottomClearOf(
    placed.map(({sheet}) => sheet),
    notice,
    gap,
  );
  const buttons = placed.flatMap((layer) => layer.buttons);
  const fields = placed.flatMap((layer) => layer.fields);
  const {left, right, height} = notice;
  const isClearAt = (bottom: number, parts: Box[]) =>
    bottomClearOf(parts, {left, right, top: bottom - height, bottom}, 0) === bottom;
  const buttonsAndFields = [...buttons, ...fields];
  const places = [
    aboveSheets,
    bottomClearOf(buttonsAndFields, notice, gap),
    ...(isClearAt(highest, buttonsAndFields) ? [highest] : []),
    bottomClearOf(buttons, notice, gap),
  ];
  const bottom = places.find((one) => one >= highest) ?? highest;
  const isWhole = bottom <= window.innerHeight - (spaceBelowView() ?? 0);
  const hasRoom = isWhole && isClearAt(bottom, buttons);
  notices.style.setProperty(LIFT, `${window.innerHeight - bottom}px`);
  notices.toggleAttribute(WAITS, !hasRoom);
  return hasRoom;
}

export function placesNoticesOver(
  notices: HTMLElement,
  layers: readonly HTMLElement[],
  onRoom: (hasRoom: boolean) => void,
) {
  const follow = () => onRoom(place(notices, layers));
  const sizes = new ResizeObserver(follow);
  const observeSizes = () => {
    sizes.disconnect();
    for (const part of [notices, ...layers.flatMap((layer) => [layer, ...buttonsIn(layer)])])
      sizes.observe(part);
  };
  const contents = new MutationObserver(() => {
    observeSizes();
    follow();
  });
  const styles = new MutationObserver(follow);

  follow();
  observeSizes();
  for (const layer of layers) {
    contents.observe(layer, {childList: true, subtree: true});
    for (const part of [layer, layer.parentElement!])
      styles.observe(part, {attributeFilter: ['style']});
    layer.addEventListener('scroll', follow, {capture: true, passive: true});
    layer.addEventListener('focusin', follow);
    layer.addEventListener('focusout', follow);
  }
  window.addEventListener('resize', follow);
  return () => {
    sizes.disconnect();
    contents.disconnect();
    styles.disconnect();
    for (const layer of layers) {
      layer.removeEventListener('scroll', follow, {capture: true});
      layer.removeEventListener('focusin', follow);
      layer.removeEventListener('focusout', follow);
    }
    window.removeEventListener('resize', follow);
    notices.style.removeProperty(LIFT);
    notices.removeAttribute(WAITS);
    onRoom(true);
  };
}
