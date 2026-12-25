import {type ReactNode, useContext, useLayoutEffect} from 'react';
import {createPortal} from 'react-dom';

import {LayerSteps} from './layer-steps';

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
