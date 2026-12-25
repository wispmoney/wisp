import {
  type ReactNode,
  type RefObject,
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';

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

type LayerStepProps = {
  title: string;
  onBack?: () => void;
  backLocked?: boolean;
  footer?: ReactNode;
  children?: ReactNode;
};

export function LayerStep({title, onBack, backLocked = false, footer, children}: LayerStepProps) {
  const steps = useContext(LayerSteps);
  if (!steps) throw new Error('LayerStep needs a Layer with steps around it');
  const {show, backRef, footer: footerPlace} = steps;
  const hasBack = onBack !== undefined;
  const hasFooter = Boolean(footer);
  useLayoutEffect(() => {
    backRef.current = onBack;
  });
  useLayoutEffect(
    () => show({title, hasBack, backLocked, hasFooter}),
    [show, title, hasBack, backLocked, hasFooter],
  );
  useLayoutEffect(() => () => show(null), [show]);
  return (
    <>
      {children}
      {hasFooter && createPortal(footer, footerPlace)}
    </>
  );
}
