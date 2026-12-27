import {FailedLoad} from '@/components/core/failed-load';
import {TextField} from '@/components/core/field';
import {HoldRoom} from '@/components/core/hold-room';
import {SelectField} from '@/components/core/select-field';
import type {ReadOfData} from '@/hooks/use-held-failure';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {OTHER_BANK} from '../utils/layout-mapping';

const LISTED_AS = 'Files of this layout are listed under this name.';
const LONGEST_NAME = 60;

export function LayoutBankField({
  list,
  banks,
  choice,
  onChoice,
  otherName,
  onOtherName,
  refusal,
  busy,
}: {
  list: ReadOfData;
  banks: readonly string[];
  choice: string;
  onChoice: (choice: string) => void;
  otherName: string;
  onOtherName: (name: string) => void;
  refusal: string | undefined;
  busy: boolean;
}) {
  const failure = useHeldFailure(list);
  const isLoading = list.data === undefined;
  const isOther = !isLoading && choice === OTHER_BANK;
  const field = (
    <SelectField
      label='Bank'
      placeholder='Choose a bank'
      value={isLoading ? null : choice}
      shown={isLoading ? 'Loading your banks…' : undefined}
      options={[
        ...banks.map((bank) => ({value: bank, label: bank})),
        {value: OTHER_BANK, label: 'Other', startsGroup: banks.length > 0},
      ]}
      busy={busy || isLoading}
      hint={isOther ? undefined : LISTED_AS}
      failure={{text: isOther ? undefined : refusal}}
      onValueChange={onChoice}
    />
  );
  if (failure)
    return (
      <HoldRoom room={[field]}>
        <FailedLoad size='line' title="Couldn't load your banks" failure={failure} />
      </HoldRoom>
    );
  return (
    <>
      {field}
      {isOther && (
        <TextField
          label='Bank name'
          value={otherName}
          maxLength={LONGEST_NAME}
          autoComplete='off'
          busy={busy}
          hint={LISTED_AS}
          refused={refusal !== undefined}
          failure={{text: refusal}}
          onChange={(event) => onOtherName(event.target.value)}
        />
      )}
    </>
  );
}
