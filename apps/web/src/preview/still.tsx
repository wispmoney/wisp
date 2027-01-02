import type {ExampleAnswers} from '@wisp/contracts';
import {createRoot} from 'react-dom/client';

import {answerFrom, setClockTo} from './prepared-answers';
import {startPreview} from './preview-app';
import {whenDrawn} from './when-drawn';

export async function drawStill(name: string, answers: ExampleAnswers) {
  setClockTo(answers.day);
  answerFrom(answers);
  const place = document.getElementById('live')!;
  const root = createRoot(place, {identifierPrefix: `still-${name}`});
  const drawn = whenDrawn(place, {quietMs: 1000, longestMs: 120_000});
  root.render(await startPreview());
  await drawn;
  return place.innerHTML;
}
