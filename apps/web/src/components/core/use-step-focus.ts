import {type RefObject, useEffect, useRef} from 'react';

import {canTakeFocusBack} from '@/utils/is-shown';
import {scrollerOf} from '@/utils/scroller-of';

const STEP_OPENER = 'button, a, input, [role="option"]';

const topOf = (element: HTMLElement) => element.getBoundingClientRect().top;

function isInSight(element: HTMLElement) {
  const area = scrollerOf(element)?.getBoundingClientRect();
  const {top, bottom} = element.getBoundingClientRect();
  return !area || (bottom > area.top && top < area.bottom);
}

export function useStepFocus(
  open: boolean,
  title: string,
  titleRef: RefObject<HTMLHeadingElement | null>,
  body: HTMLElement | null,
  stepId?: string,
) {
  const pressed = useRef<StepOpener | null>(null);
  useEffect(() => {
    if (!body) return;
    const remember = (event: Event) => {
      const control = (event.target as Element).closest<HTMLElement>(STEP_OPENER);
      if (control)
        pressed.current = {
          control,
          name: openerName(control),
          index: [...body.querySelectorAll(STEP_OPENER)].indexOf(control),
          top: topOf(control),
        };
    };
    const forget = () => (pressed.current = null);
    body.addEventListener('click', remember, true);
    document.addEventListener('click', forget);
    return () => {
      body.removeEventListener('click', remember, true);
      document.removeEventListener('click', forget);
    };
  }, [body]);
  const openedFrom = useRef(new Map<string, StepOpener>());
  const shown = useRef<{title: string; stepId?: string} | null>(null);
  const steps = useRef<{title: string; stepId?: string; opener: StepOpener | undefined}[]>([]);
  useEffect(() => {
    if (!open) {
      steps.current = [];
      shown.current = null;
      return;
    }
    const last = shown.current;
    shown.current = {title, stepId};
    if (last === null || (last.title === title && last.stepId === stepId)) return;
    const sameStep = steps.current.findIndex(
      (step) => step.title === title && step.stepId === stepId,
    );
    const earlier =
      sameStep < 0 && last.title !== title
        ? steps.current.findIndex((step) => step.title === title)
        : sameStep;
    const known = steps.current[earlier];
    let target: HTMLElement | null = null;
    let field: HTMLElement | null = null;
    let pressedAt: number | undefined;
    if (known) {
      const {opener, stepId: openedStepId} = known;
      if (openedStepId === stepId) {
        target = findOpener(body, opener);
        pressedAt = opener?.top;
      }
      steps.current.length = earlier;
    } else {
      const opener = pressed.current ?? openedFrom.current.get(title);
      if (opener) openedFrom.current.set(title, opener);
      steps.current.push({...last, opener});
      field = focusedFieldIn(body);
    }
    const place = target ?? field ?? titleRef.current;
    place?.focus({preventScroll: true});
    const showPlace = () => {
      const standsWherePressed =
        target &&
        pressedAt !== undefined &&
        Math.abs(topOf(target) - pressedAt) < 1 &&
        isInSight(target);
      if (!standsWherePressed) place?.scrollIntoView({block: 'nearest'});
    };
    showPlace();
    // Base UI: scrolls a new list to its ticked option in the next frame.
    let frame = 0;
    queueMicrotask(() => (frame = requestAnimationFrame(showPlace)));
    return () => cancelAnimationFrame(frame);
  }, [open, title, titleRef, body, stepId]);
}

const focusedFieldIn = (body: HTMLElement | null) =>
  body?.querySelector<HTMLElement>('input:focus, textarea:focus') ?? null;

type StepOpener = {control: HTMLElement; name: string | null; index: number; top: number};

const openerName = ({dataset, textContent}: HTMLElement) => dataset.opens ?? textContent;

const findOpener = (body: HTMLElement | null, opener: StepOpener | undefined) => {
  if (!body || !opener) return null;
  if (canTakeFocusBack(opener.control)) return opener.control;
  const controls = [...body.querySelectorAll<HTMLElement>(STEP_OPENER)];
  const inPlace = controls[opener.index];
  if (inPlace && openerName(inPlace) === opener.name) return inPlace;
  return controls.find((control) => openerName(control) === opener.name) ?? inPlace ?? null;
};
