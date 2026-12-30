import type {RecurringSeries} from '@wisp/contracts';
import {
  type ReactNode,
  type RefObject,
  useImperativeHandle,
  useLayoutEffect,
  useState,
} from 'react';
import {createPortal} from 'react-dom';

import {FailedLoad} from '@/components/core/failed-load';
import {Layer, type LayerProps} from '@/components/core/layer';
import {DetailsBones} from '@/features/transactions/components/details/details-bones';
import type {DetailsLayer} from '@/features/transactions/components/details/transaction-details';

import type {usePanelContent} from '../hooks/use-panel-content';

type Header = Omit<DetailsLayer, 'children'>;
type ShowHeader = (header: Header | undefined) => void;

export function PanelLayer({
  headerRef,
  ...layer
}: Omit<LayerProps, 'field'> & {headerRef: RefObject<ShowHeader | null>}) {
  const [header, setHeader] = useState<Header>();
  useImperativeHandle(headerRef, () => setHeader, []);
  return <Layer {...layer} {...header} />;
}

export function OpenedPayment({
  id,
  open,
  slot,
  series: {key, direction},
  loading: {content, failure},
  headerRef,
  onBack,
  onOpen,
}: {
  id: string;
  open: boolean;
  slot: HTMLElement;
  series: RecurringSeries;
  loading: ReturnType<typeof usePanelContent>;
  headerRef: RefObject<ShowHeader | null>;
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  if (content)
    return (
      <content.TransactionSteps
        transactionId={id}
        open={open}
        seriesInView={{key, direction, onBack}}
        onOpenTransaction={onOpen}
      >
        {({children, ...header}) => (
          <InPanel slot={slot} header={header} headerRef={headerRef}>
            {children}
          </InPanel>
        )}
      </content.TransactionSteps>
    );
  return createPortal(
    failure ? (
      <FailedLoad
        size='page'
        titleAs='h3'
        title="Couldn't load this transaction"
        failure={failure}
      />
    ) : (
      <DetailsBones recurring={direction} />
    ),
    slot,
  );
}

function InPanel({
  slot,
  header,
  headerRef,
  children,
}: {
  slot: HTMLElement;
  header: Header;
  headerRef: RefObject<ShowHeader | null>;
  children: ReactNode;
}) {
  useLayoutEffect(() => headerRef.current?.(header));
  useLayoutEffect(() => {
    const show = headerRef.current;
    return () => show?.(undefined);
  }, [headerRef]);
  return createPortal(children, slot);
}
