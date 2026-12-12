import {PropertyRow} from '@/components/shared/property-list';
import {TextAction} from '@/components/shared/text-action';

import {useInstallWay} from '../use-install';
import {InstallButton} from './install-button';

/** Offers installing Wisp where this device lets a page start it or has steps to follow. */
export function InstallSetting() {
  const way = useInstallWay();
  if (way !== 'steps' && way !== 'prompt') return null;
  return (
    <PropertyRow label='App' className='max-sm:grid-cols-1 max-sm:gap-y-1 max-sm:py-2'>
      <div className='flex min-w-0 items-baseline justify-between gap-2'>
        <span className='min-w-0'>Opens from its own icon</span>
        <InstallButton
          way={way}
          trigger={
            <TextAction className='-mr-2 shrink-0' aria-label='Install Wisp'>
              Install
            </TextAction>
          }
        />
      </div>
    </PropertyRow>
  );
}
