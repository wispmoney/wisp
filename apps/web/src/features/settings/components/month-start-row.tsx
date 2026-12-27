import {SavingRow} from '@/components/shared/saving-row';
import {ordinal} from '@/utils/ordinal';

import {useUpdateMonthStart} from '../api/use-patch-account';
import {useOpenSettingsForm} from './use-settings-form';

export function MonthStartRow({saved}: {saved: number}) {
  const openForm = useOpenSettingsForm();
  const {isPending} = useUpdateMonthStart();
  return (
    <SavingRow
      data-setting='month-start'
      label='Month start'
      value={ordinal(saved)}
      saving={isPending}
      onOpen={({currentTarget}) => openForm({form: 'change-month-start'}, currentTarget)}
    />
  );
}
