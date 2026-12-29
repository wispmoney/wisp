import {useState} from 'react';

import {HoldRoom} from '@/components/core/hold-room';
import {Layer} from '@/components/core/layer';
import {LayerIntro} from '@/components/core/layer-intro';
import {type SearchItem, SearchList} from '@/components/core/search-list';
import {useIsOnline} from '@/hooks/use-connection';
import {offlineReason} from '@/utils/offline-reason';

import {SavingRow} from './saving-row';

const OFFLINE = offlineReason('save');

type SettingsPickerRowProps = {
  setting: string;
  label: string;
  value: string;
  oneLine?: boolean;
  saving: boolean;
  description: string;
  search: {label: string; noMatch: string | ((query: string) => string)};
  items: SearchItem[];
  chosen: string | null;
  onQueryChange?: (query: string) => void;
  onChoose: (value: string) => void;
};

export function SettingsPickerRow({
  setting,
  label,
  value,
  oneLine,
  saving,
  description,
  search,
  items,
  chosen,
  onQueryChange,
  onChoose,
}: SettingsPickerRowProps) {
  const online = useIsOnline();
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <SavingRow
        data-setting={setting}
        label={label}
        value={value}
        oneLine={oneLine}
        saving={saving}
        onOpen={({currentTarget}) => {
          onQueryChange?.('');
          setOpener(currentTarget);
          setOpen(true);
        }}
      />
      <Layer open={open} title={label} opener={opener} onClose={() => setOpen(false)}>
        <div className='min-h-picker-list'>
          <SearchList
            clearable
            off={!online}
            line={
              <LayerIntro>
                <span role='status'>
                  <HoldRoom as='text' room={[description, OFFLINE]}>
                    {online ? description : OFFLINE}
                  </HoldRoom>
                </span>
              </LayerIntro>
            }
            label={search.label}
            empty={search.noMatch}
            items={items}
            value={chosen}
            onQueryChange={onQueryChange}
            onValueChange={(next) => {
              setOpen(false);
              onChoose(next);
            }}
          />
        </div>
      </Layer>
    </>
  );
}
