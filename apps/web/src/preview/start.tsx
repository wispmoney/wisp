import {createRoot} from 'react-dom/client';

import {isShown} from '@/utils/is-shown';
import {startFont} from '@/utils/start-font';

import builtAnswers from '../../preview/answers.json?url';
import {answerFrom, newestAnswers, setClockTo} from './prepared-answers';
import {startPreview} from './preview-app';
import type {Preview} from './preview-window';
import {keepViewOnly} from './view-only';
import {whenDrawn} from './when-drawn';

declare const PREVIEW_ANSWERS: {today: string; kinds: readonly string[]};

export async function start(): Promise<Preview> {
  const answers = await newestAnswers(PREVIEW_ANSWERS.today, builtAnswers, PREVIEW_ANSWERS.kinds);
  setClockTo(answers.day);
  answerFrom(answers);
  keepViewOnly();

  const [app] = await Promise.all([
    startPreview(),
    startFont('Geist Variable'),
    startFont('Newsreader Variable'),
    startFont('Newsreader Figures'),
  ]);
  const live = document.getElementById('live')!;
  const drawn = whenDrawn(live, {quietMs: 0, longestMs: 15_000});
  createRoot(live).render(app);
  await drawn;

  for (const still of document.querySelectorAll('[data-still]')) still.remove();
  live.removeAttribute('inert');
  live.removeAttribute('style');
  live.querySelector('header')!.ariaLabel = 'Example account';
  performance.mark('preview-usable');
  return {
    press: (x, y) => {
      const pressed = document.elementFromPoint(x, y);
      if (pressed instanceof HTMLElement || pressed instanceof SVGElement)
        pressed.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}));
    },
    focusFirst: () => [...live.querySelectorAll<HTMLElement>('a[href]')].find(isShown)?.focus(),
  };
}
