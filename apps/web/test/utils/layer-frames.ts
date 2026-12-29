import type {Page} from '@playwright/test';

type LayerFrame = {
  top: number;
  footBottom: number | undefined;
  opacity: number;
  focused: boolean;
  animated: boolean;
  step: number;
};
type Recording = {layerFrames: LayerFrame[]};

function record() {
  const frames: LayerFrame[] = [];
  Object.assign(window, {layerFrames: frames});
  const steps: (Element | undefined)[] = [];
  const look = () => {
    if ((window as unknown as Recording).layerFrames !== frames) return;
    const layer = document.querySelector('[data-layer]');
    if (layer) {
      const step = [...layer.querySelectorAll('[data-step]')].pop();
      if (!steps.includes(step)) steps.push(step);
      frames.push({
        top: layer.getBoundingClientRect().top,
        footBottom: layer.querySelector('footer')?.getBoundingClientRect().bottom,
        opacity: Number(getComputedStyle(layer).opacity),
        focused: layer.contains(document.activeElement),
        animated: layer.getAnimations().length > 0,
        step: steps.indexOf(step),
      });
    }
    requestAnimationFrame(look);
  };
  look();
}

export const recordLayer = (page: Page) => page.evaluate(record);
export const recordLayerFromLoad = (page: Page) => page.addInitScript(record);

export async function settledLayerFrames(page: Page, {inNextStep = false} = {}) {
  await page.waitForFunction(
    (afterStep) => {
      const last = (window as unknown as Recording).layerFrames.slice(-6);
      return (
        last.length === 6 &&
        last.every(
          ({top, opacity, animated, step}) =>
            !animated && top === last[0].top && opacity === last[0].opacity && step > afterStep,
        )
      );
    },
    inNextStep ? 0 : -1,
  );
  return page.evaluate(() => (window as unknown as Recording).layerFrames);
}
