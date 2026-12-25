import {type RefObject, createContext, useMemo, useRef, useState} from 'react';

type ShownStep = {title: string; hasBack: boolean; backLocked: boolean; hasFooter: boolean};

type Steps = {
  show: (step: ShownStep | null) => void;
  backRef: RefObject<(() => void) | undefined>;
  footer: HTMLElement;
};

export const LayerSteps = createContext<Steps | null>(null);

export function useLayerSteps() {
  const [step, show] = useState<ShownStep | null>(null);
  const backRef = useRef<() => void>(undefined);
  const [footer] = useState(() => {
    const element = document.createElement('div');
    element.className = 'contents';
    return element;
  });
  const steps = useMemo<Steps>(() => ({show, backRef, footer}), [footer]);
  return {step, steps};
}
