import {useMatches, useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {StepMovement} from '@/components/core/step-movement';
import {useWide} from '@/components/core/use-wide';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useDetailsSteps} from '@/hooks/use-details';
import {useShownDetailsPlace} from '@/hooks/use-details-place';
import {useLazyCode} from '@/hooks/use-lazy-code';
import {openerElement, useFocusOpener} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {
  type Details,
  type DetailsKind,
  detailsNamed,
  nameOfDetails,
  shownDetails,
} from '@/utils/details-address';
import {placeForDetails} from '@/utils/place-for-details';

import {DETAILS_CONTENT} from './details-content';
import {
  type DetailsContentProps,
  DetailsSlot,
  HeadedLayer,
  InDetailsSlot,
  type ShowHeader,
} from './details-frame';
import {useLeftDetails} from './use-left-details';

const TITLES: Record<DetailsKind, string> = {
  transaction: 'Transaction',
  merchant: 'Merchant',
  recurring: 'Recurring payment',
  allRecurring: 'All recurring',
  account: 'Account',
};

function DetailsContent({kind, ...props}: DetailsContentProps & {kind: DetailsKind}) {
  const {content: Content, failure} = useLazyCode(DETAILS_CONTENT[kind], props.open, {
    reloadsItself: true,
  });
  const kept = useLeftDetails();
  if (Content) return <Content {...props} />;
  if (!failure) return null;
  return (
    <InDetailsSlot
      slot={props.slot}
      headerRef={props.headerRef}
      header={{title: TITLES[kind], onBack: props.onBack}}
      kept={kept}
    >
      <FailedLoad size='page' titleAs='h3' title="Couldn't load the details" failure={failure} />
    </InDetailsSlot>
  );
}

type Shown = {
  details: Details | undefined;
  name: string | undefined;
  open: boolean;
  depth: number;
  visit: number;
  layer: number;
  alreadyOpen: boolean;
};

function useShownDetails(panel: HTMLElement | null | undefined, wide: boolean) {
  const router = useRouter();
  const {leftDetails, details: trail} = useShownEntry();
  const details = useMatches({select: shownDetails, structuralSharing: true});
  const open = details !== undefined;
  const depth = trail?.below.length ?? 0;
  const name = details && (trail?.session ?? nameOfDetails(details));
  const [shown, setShown] = useState<Shown>({
    details,
    name,
    open,
    depth,
    visit: 0,
    layer: 0,
    alreadyOpen: !router.state.resolvedLocation,
  });
  const isReturn = leftDetails !== undefined;
  const isOpening = open && !shown.open;
  const startsOver = isOpening && (isReturn || details.kind !== 'transaction');
  const isNext = open && (startsOver || name !== shown.name);
  if (open !== shown.open || isNext) {
    const startsLayer = isNext && (!shown.open || depth === shown.depth);
    setShown({
      details: details ?? shown.details,
      name: name ?? shown.name,
      open,
      depth: isNext ? depth : shown.depth,
      visit: isNext ? shown.visit + 1 : shown.visit,
      layer: startsLayer ? shown.layer + 1 : shown.layer,
      alreadyOpen: startsLayer ? shown.open || isReturn : shown.alreadyOpen,
    });
  } else if (details && details.id !== shown.details?.id) setShown({...shown, details});
  else if (!open && shown.details && wide && !panel)
    setShown({...shown, details: undefined, name: undefined});
  return shown;
}

export function DetailsSheet() {
  const wide = useWide();
  const place = useShownDetailsPlace();
  const accountId = useCurrentAccountId();
  const entry = useShownEntry();
  const {details, name, open, depth, visit, layer, alreadyOpen} = useShownDetails(
    place?.panel,
    wide,
  );
  const steps = useDetailsSteps();
  useFocusOpener();
  const router = useRouter();
  useEffect(() => {
    if (wide && placeForDetails(router.latestLocation, wide)) void router.invalidate();
  }, [wide, router]);
  const headerRef = useRef<ShowHeader | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const opener = useCallback(
    () => place?.opener() ?? (entry.opener ? (openerElement(entry.opener) ?? null) : null),
    [place, entry],
  );
  if (!details) return null;
  const {below = []} = entry.details ?? {};
  const from = detailsNamed(below[below.length - 1]);
  const step = `${name} ${depth}`;
  return (
    <>
      <HeadedLayer
        key={`layer ${accountId} ${layer}`}
        headerRef={headerRef}
        back={steps.back}
        open={open}
        title={TITLES[details.kind]}
        stepId={step}
        fillsPhone
        alreadyOpen={alreadyOpen}
        panel={place?.panel ?? null}
        opener={opener}
        onClose={place ? place.close : () => steps.close()}
      >
        <StepMovement isInAddress step={step} place={depth}>
          <DetailsSlot onSlot={setSlot} />
        </StepMovement>
      </HeadedLayer>
      {slot && (
        <DetailsContent
          key={`content ${accountId} ${visit}`}
          kind={details.kind}
          id={details.id}
          open={open}
          slot={slot}
          headerRef={headerRef}
          from={from}
          onBack={open && from ? steps.back : undefined}
          onOpen={steps.openFurther}
          onMoved={steps.rename}
          onClose={place ? place.close : () => steps.close()}
          onGone={() => (from ? steps.back() : steps.close())}
        />
      )}
    </>
  );
}
