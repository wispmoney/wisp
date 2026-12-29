import {useRouter} from '@tanstack/react-router';
import {useState} from 'react';

import {PERIODS} from '@/components/charts/period-bar';
import {Layer, type LayerProps} from '@/components/core/layer';

import {useMerchantPlace} from '../hooks/use-merchant-place';
import type {MerchantInterval} from '../utils/merchant-periods';
import {MerchantDetails} from './merchant-details';

type MerchantLayerProps = Pick<LayerProps, 'onClose'> & {
  id: string | undefined;
  panel: HTMLElement | null;
  openerOf: (id: string) => HTMLElement | null;
};

export function MerchantLayer({id, panel, openerOf, onClose}: MerchantLayerProps) {
  const router = useRouter();
  const isReturn = useMerchantPlace(id) !== undefined;
  const [last, setLast] = useState({
    id,
    open: id !== undefined,
    visit: 0,
    alreadyOpen: isReturn || !router.state.resolvedLocation,
  });
  const open = id !== undefined;
  if (open !== last.open || (open && id !== last.id)) {
    const isNew = open && !(last.open && id === last.id);
    setLast({
      id: id ?? last.id,
      open,
      visit: isNew ? last.visit + 1 : last.visit,
      alreadyOpen: isNew ? last.open : last.alreadyOpen,
    });
  }
  const [table, setTable] = useState<{visit: number; interval: MerchantInterval}>();
  const shownTable = table?.visit === last.visit ? table : undefined;
  const merchant = last.id;
  if (merchant === undefined) return null;
  return (
    <Layer
      open={open}
      alreadyOpen={last.alreadyOpen}
      title={shownTable ? PERIODS[shownTable.interval].title : 'Merchant'}
      panel={panel}
      fillsPhone
      opener={() => openerOf(merchant)}
      onClose={onClose}
      onBack={shownTable && (() => setTable(undefined))}
    >
      <MerchantDetails
        key={last.visit}
        id={merchant}
        isTable={shownTable !== undefined}
        onTable={(interval) => setTable({visit: last.visit, interval})}
      />
    </Layer>
  );
}
