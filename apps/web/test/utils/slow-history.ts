import type {Page} from '@playwright/test';

const STEP_TAKES = 400;

export function slowStepsBack(page: Page) {
  return page.evaluate((delay) => {
    // WebKit: goes back in the history some time after the call that asked for it.
    const go = history.go.bind(history);
    history.go = (by) => void setTimeout(() => go(by), delay);
    history.back = () => history.go(-1);
  }, STEP_TAKES);
}

export function dropNextStepBack(page: Page) {
  return page.evaluate(() => {
    const [go, back] = [history.go.bind(history), history.back.bind(history)];
    history.go = history.back = () => {
      history.go = go;
      history.back = back;
    };
  });
}
