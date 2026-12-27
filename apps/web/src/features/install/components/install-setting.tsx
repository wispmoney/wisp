import {PropertyGroup, PropertyRow} from '@/components/core/property-row';

import {useInstallWay} from '../use-install';
import {InstallButton} from './install-button';

export function InstallSetting() {
  const way = useInstallWay();
  if (way !== 'steps' && way !== 'prompt') return null;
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
