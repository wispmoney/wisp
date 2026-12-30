import {useMatches, useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useState} from 'react';

import {useWide} from '@/components/core/use-wide';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useDetailsSteps} from '@/hooks/use-details';
import {useShownDetailsPlace} from '@/hooks/use-details-place';
import {openerElement} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {type Details, detailsIn, nameOfDetails, placeForDetails} from '@/utils/details-address';

import {DetailsSheet, loadDetailsCode} from './details-code';

const AFTER_FIRST_VIEW_MS = 1000;

const preloadDetails = () => void loadDetailsCode('transaction');

type Shown = {
  details: Details | undefined;
  open: boolean;
  index: number;
  visit: number;
  layer: number;
  alreadyOpen: boolean;
};

const isSame = (one: Details | undefined, other: Details | undefined) =>
  one && other ? nameOfDetails(one) === nameOfDetails(other) : one === other;

function useShownDetails(panel: HTMLElement | null | undefined, wide: boolean) {
  const router = useRouter();
  const {__TSR_index: index} = useShownEntry();
  const details = useMatches({
    select: (matches) => {
      const page = matches[matches.length - 1];
      return page && detailsIn(page.pathname, page.search);
    },
    structuralSharing: true,
  });
  const open = details !== undefined;
  const [shown, setShown] = useState<Shown>({
    details,
    open,
    index,
    visit: 0,
    layer: 0,
    alreadyOpen: !router.state.resolvedLocation,
  });
  const isNext = open && !isSame(details, shown.details);
  if (open !== shown.open || isNext) {
    const startsLayer = isNext && (!shown.open || index === shown.index);
    setShown({
      details: details ?? shown.details,
      open,
      index: isNext ? index : shown.index,
      visit: isNext ? shown.visit + 1 : shown.visit,
      layer: startsLayer ? shown.layer + 1 : shown.layer,
      alreadyOpen: startsLayer ? shown.open : shown.alreadyOpen,
    });
  } else if (!open && shown.details && wide && !panel) setShown({...shown, details: undefined});
  return shown;
}

export function DetailsHost() {
  const router = useRouter();
  const wide = useWide();
  const place = useShownDetailsPlace();
  const accountId = useCurrentAccountId();
  const entry = useShownEntry();
  const {details, open, index, visit, layer, alreadyOpen} = useShownDetails(place?.panel, wide);
  const steps = useDetailsSteps();

  useEffect(() => {
    const timer = window.setTimeout(preloadDetails, AFTER_FIRST_VIEW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (wide && placeForDetails(router.latestLocation, wide)) void router.invalidate();
  }, [wide, router]);

  const opener = useCallback(
    () => place?.opener() ?? (entry.opener ? (openerElement(entry.opener) ?? null) : null),
    [place, entry],
  );
  if (!details) return null;
  return (
    <DetailsSheet
      details={details}
      open={open}
      index={index}
      visit={visit}
      layer={layer}
      alreadyOpen={alreadyOpen}
      accountId={accountId}
      panel={place?.panel ?? null}
      opener={opener}
      onClose={place ? place.close : () => steps.close()}
      onBack={open && entry.details?.below.length ? steps.back : undefined}
      onOpen={steps.openFurther}
    />
  );
}
