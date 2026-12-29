import type {Page} from '@playwright/test';

type LayerFrame = {
  top: number;
  footBottom: number | undefined;
  opacity: number;
  focused: boolean;
  animated: boolean;
};
type Recording = {layerFrames: LayerFrame[]};

function record() {
  const frames: LayerFrame[] = [];
  Object.assign(window, {layerFrames: frames});
  const look = () => {
    if ((window as unknown as Recording).layerFrames !== frames) return;
    const layer = document.querySelector('[data-layer]');
    if (layer)
      frames.push({
        top: layer.getBoundingClientRect().top,
        footBottom: layer.querySelector('footer')?.getBoundingClientRect().bottom,
        opacity: Number(getComputedStyle(layer).opacity),
        focused: layer.contains(document.activeElement),
        animated: layer.getAnimations().length > 0,
      });
    requestAnimationFrame(look);
  };
  look();
}

export const recordLayer = (page: Page) => page.evaluate(record);
export const recordLayerFromLoad = (page: Page) => page.addInitScript(record);

export async function settledLayerFrames(page: Page) {
  await page.waitForFunction(() => {
    const last = (window as unknown as Recording).layerFrames.slice(-6);
    return (
      last.length === 6 &&
      last.every(
        ({top, opacity, animated}) =>
          !animated && top === last[0].top && opacity === last[0].opacity,
      )
    );
  });
  return page.evaluate(() => (window as unknown as Recording).layerFrames);
}
