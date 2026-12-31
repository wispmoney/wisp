import {TextField} from '@/components/core/field';
import {SelectField} from '@/components/core/select-field';

import {OTHER_BANK} from '../utils/layout-mapping';

export const LISTED_AS = 'Files like this one are listed under this name.';
const LONGEST_NAME = 60;

export function LayoutBankField({
  banks,
  choice,
  onChoice,
  otherName,
  onOtherName,
  refusal,
  busy,
}: {
  banks: readonly string[];
  choice: string;
  onChoice: (choice: string) => void;
  otherName: string;
  onOtherName: (name: string) => void;
  refusal: string | undefined;
  busy: boolean;
}) {
  const isOther = choice === OTHER_BANK;
  return (
    <>
      <SelectField
        label='Bank'
        placeholder='Choose a bank'
        value={choice}
        options={[
          ...banks.map((bank) => ({value: bank, label: bank})),
          {value: OTHER_BANK, label: 'Other', startsGroup: banks.length > 0},
        ]}
        busy={busy}
        hint={isOther ? undefined : LISTED_AS}
        failure={{text: isOther ? undefined : refusal}}
        onValueChange={onChoice}
      />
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
