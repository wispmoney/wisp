import type {Page} from '@playwright/test';

type LayerFrame = {
  top: number;
  bottom: number;
  footBottom: number | undefined;
  opacity: number;
  focused: boolean;
  animated: boolean;
  words: string;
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
        bottom: layer.getBoundingClientRect().bottom,
        footBottom: layer.querySelector('footer')?.getBoundingClientRect().bottom,
        opacity: Number(getComputedStyle(layer).opacity),
        focused: layer.contains(document.activeElement),
        animated: layer.getAnimations().length > 0,
        words: layer.textContent,
        step: steps.indexOf(step),
      });
    }
    requestAnimationFrame(look);
  };
  look();
}

export async function mostLayersDuring(page: Page, act: () => Promise<void>) {
  await page.evaluate(() => {
    const counts: number[] = [];
    Object.assign(window, {layerCounts: counts});
    const look = () => {
      if ((window as unknown as {layerCounts?: number[]}).layerCounts !== counts) return;
      counts.push(document.querySelectorAll('[data-layer]').length);
      requestAnimationFrame(look);
    };
    look();
  });
  await act();
  return page.evaluate(() => {
    const recording = window as unknown as {layerCounts?: number[]};
    const most = Math.max(...recording.layerCounts!);
    delete recording.layerCounts;
    return most;
  });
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

export const recordedLayerFrames = (page: Page) =>
  page.evaluate(() => (window as unknown as Recording).layerFrames);

export async function topsAfterRelease(page: Page, held: number) {
  const tops = (await recordedLayerFrames(page)).map(({top}) => top);
  return tops.slice(tops.findIndex((top) => top >= held));
}

type Slide = {tops: number[]; feet: number[]};

export const recordSlideInSteps = (page: Page) =>
  page.evaluate(() => {
    const slide: Slide = {tops: [], feet: []};
    Object.assign(window, {layerSlide: slide});
    const layer = document.querySelector('[data-layer]')!;
    const measure = ({target}: Event) => {
      if (target !== layer) return;
      layer.removeEventListener('animationstart', measure);
      const moving = layer.getAnimations({subtree: true});
      for (const part of [0, 0.1, 0.25, 0.5, 1]) {
        for (const animation of moving) {
          animation.pause();
          animation.currentTime = part * Number(animation.effect!.getComputedTiming().endTime);
        }
        slide.tops.push(layer.getBoundingClientRect().top);
        slide.feet.push(layer.querySelector('footer')!.getBoundingClientRect().bottom);
      }
      for (const animation of moving) {
        animation.currentTime = 0;
        animation.play();
      }
    };
    layer.addEventListener('animationstart', measure);
  });

export const recordedSlide = (page: Page) =>
  page.evaluate(() => (window as unknown as {layerSlide: Slide}).layerSlide);
