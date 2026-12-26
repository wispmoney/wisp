import {useRef} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {DetailsRail} from '@/components/shared/details-rail';
import {Bone, TextBone} from '@/components/shared/loading';
import {PanelCornerButton} from '@/components/shared/panel-corner-button';
import {PropertyHeader, PropertyList, PropertyRow} from '@/components/shared/property-list';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {TooltipProvider} from '@/components/ui/tooltip';
import {useHasRail} from '@/hooks/use-has-rail';

import type {usePanelContent} from '../hooks/use-panel-content';

type OpenedPaymentProps = {
  id: string | null;
  name: string;
  loading: ReturnType<typeof usePanelContent>;
  onClose: () => void;
  onOpen: (id: string | null) => void;
  returnFocus: () => void;
};

export function OpenedPayment(props: OpenedPaymentProps) {
  const {id, name, onClose, returnFocus} = props;
  const hasRail = useHasRail();
  const goesBack = useRef(false);
  const onOpen = (next: string | null) => {
    goesBack.current = next === null;
    props.onOpen(next);
  };
  const details = id && (
    // Radix: tooltips under one TooltipProvider skip the delay when moving from one to the next.
    <TooltipProvider delayDuration={300}>
      <Details {...props} id={id} onOpen={onOpen} pinClose={hasRail} />
    </TooltipProvider>
  );
  if (hasRail)
    return (
      details && (
        <DetailsRail label='Recurring payment' onClose={onClose} focusOnOpen>
          {details}
        </DetailsRail>
      )
    );
  return (
    <ResponsiveDialog
      open={id !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <ResponsiveDialogContent
        dismiss='own'
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!goesBack.current) returnFocus();
        }}
        ownScroll
        aria-label='Recurring payment'
        className='flex h-[min(90dvh,--spacing(224))] max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-h-[90vh] sm:max-w-xl'
      >
        <ResponsiveDialogTitle className='sr-only'>{name}</ResponsiveDialogTitle>
        {details}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function Details({
  id,
  loading: {content, failure},
  onClose,
  onOpen,
  pinClose,
}: Omit<OpenedPaymentProps, 'id'> & {id: string; pinClose: boolean}) {
  if (content)
    return (
      <content.BankTransactionDetailsPanel
        transactionId={id}
        onClose={onClose}
        pinClose={pinClose}
        focusOnOpen
        back={{label: 'recurring payment', onBack: () => onOpen(null)}}
        onOpenTransaction={onOpen}
      />
    );
  return (
    <div className='relative px-4 pt-6 pb-6'>
      <PanelCornerButton
        action='close'
        place='inset'
        label='Close transaction details'
        onClick={onClose}
      />
      {failure ? (
        <FailedLoad title="Couldn't load this transaction" failure={failure} isBesideClose />
      ) : (
        <Bones />
      )}
    </div>
  );
}

function Bones() {
  return (
    <div role='status' aria-label='Loading transaction' aria-busy>
      <div aria-hidden className='@container grid grid-cols-1 gap-6'>
        <PropertyHeader
          amount={<TextBone className='w-[5em]' />}
          tile={<Bone className='size-7 shrink-0 rounded-full' />}
          title={<TextBone className='w-[9em]' />}
          caption={<TextBone className='w-[10em]' />}
        />
        <PropertyList>
          {['w-[8em]', 'w-[5em]', 'w-[5em]', 'w-[8em]'].map((width, index) => (
            <PropertyRow key={index} label={<TextBone className='w-[5em]' />}>
              <span>
                <TextBone className={width} />
              </span>
            </PropertyRow>
          ))}
        </PropertyList>
      </div>
    </div>
  );
}
