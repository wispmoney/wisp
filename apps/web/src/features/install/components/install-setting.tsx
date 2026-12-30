import {PropertyGroup, PropertyRow} from '@/components/core/property-row';

import {offersInstall, useInstallWay} from '../use-install';
import {InstallButton} from './install-button';

export function InstallSetting() {
  const way = useInstallWay();
  if (!offersInstall(way)) return null;
  return (
    <PropertyGroup title='App'>
      <InstallButton
        way={way}
        trigger={
          <PropertyRow
            label='Opens from its own icon'
            value={
              <>
                Install<span className='sr-only'> Wisp</span>
              </>
            }
            onClick={() => undefined}
          />
        }
      />
    </PropertyGroup>
  );
}
