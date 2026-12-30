import {Suspense, useRef, useState} from 'react';

import type {LayerProps} from '@/components/core/layer';
import {StepMovement} from '@/components/core/step-movement';
import {type Details, type DetailsKind, nameOfDetails} from '@/utils/details-address';

import {DETAILS_CONTENT} from './details-code';
import {type DetailsContentProps, DetailsSlot, HeadedLayer, type ShowHeader} from './details-frame';

const TITLES: Record<DetailsKind, string> = {transaction: 'Transaction'};

type DetailsSheetProps = Pick<LayerProps, 'open' | 'alreadyOpen' | 'panel' | 'opener' | 'onClose'> &
  Pick<DetailsContentProps, 'onBack' | 'onOpen'> & {
    details: Details;
    index: number;
    visit: number;
    layer: number;
    accountId: string | undefined;
  };

export function DetailsSheet({
  details,
  open,
  index,
  visit,
  layer,
  accountId,
  onBack,
  onOpen,
  ...sheet
}: DetailsSheetProps) {
  const headerRef = useRef<ShowHeader | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const Content = DETAILS_CONTENT[details.kind];
  const step = `${nameOfDetails(details)} ${index}`;
  return (
    <>
      <HeadedLayer
        key={`${accountId} ${layer}`}
        headerRef={headerRef}
        open={open}
        title={TITLES[details.kind]}
        stepId={step}
        fillsPhone
        {...sheet}
      >
        <StepMovement isInAddress step={step} place={index}>
          <DetailsSlot onSlot={setSlot} />
        </StepMovement>
      </HeadedLayer>
      {slot && (
        <Suspense>
          <Content
            key={`${accountId} ${visit}`}
            id={details.id}
            open={open}
            slot={slot}
            headerRef={headerRef}
            onBack={onBack}
            onOpen={onOpen}
          />
        </Suspense>
      )}
    </>
  );
}
