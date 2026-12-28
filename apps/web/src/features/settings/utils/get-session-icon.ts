import type {Session} from '@wisp/contracts';
import {Monitor, Smartphone, Tablet, TvMinimal} from 'lucide-react';
import type {ComponentType} from 'react';

import Chrome from '@/assets/icons/browsers/chrome';
import Edge from '@/assets/icons/browsers/edge';
import Firefox from '@/assets/icons/browsers/firefox';
import Opera from '@/assets/icons/browsers/opera';
import Safari from '@/assets/icons/browsers/safari';
import SamsungInternet from '@/assets/icons/browsers/samsung-internet';

const BROWSER_ICONS = new Map<string | undefined, ComponentType>([
  ['chrome', Chrome],
  ['chromium', Chrome],
  ['firefox', Firefox],
  ['safari', Safari],
  ['mobile safari', Safari],
  ['edge', Edge],
  ['opera', Opera],
  ['samsung browser', SamsungInternet],
]);

const DEVICE_ICONS = new Map<string | undefined, ComponentType>([
  ['mobile', Smartphone],
  ['tablet', Tablet],
  ['console', TvMinimal],
  ['smarttv', TvMinimal],
  ['wearable', TvMinimal],
  ['xr', TvMinimal],
  ['embedded', TvMinimal],
]);

export const getSessionIcon = ({browserType, deviceType}: Session) =>
  BROWSER_ICONS.get(browserType?.toLowerCase()) ??
  DEVICE_ICONS.get(deviceType?.toLowerCase()) ??
  Monitor;
