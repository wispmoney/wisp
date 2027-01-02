import type {ComponentType} from 'react';

import type * as detailsHost from '@/components/shell/details/details-host';
import type * as quickSearch from '@/components/shell/quick-search-provider';
import type * as deviceAlerts from '@/features/notifications/components/device-alerts';
import {QuickSearchContext} from '@/features/quick-search/use-quick-search';

type PropsOf<Part> = Part extends ComponentType<infer Props> ? Props : never;

const NO_SEARCH = {open: () => undefined, openByKey: () => undefined, preload: () => undefined};

export const QuickSearchProvider = ({
  children,
}: PropsOf<typeof quickSearch.QuickSearchProvider>) => (
  <QuickSearchContext value={NO_SEARCH}>{children}</QuickSearchContext>
);

export const DetailsHost: typeof detailsHost.DetailsHost = () => <></>;

export const DeviceAlerts: typeof deviceAlerts.DeviceAlerts = () => null;
