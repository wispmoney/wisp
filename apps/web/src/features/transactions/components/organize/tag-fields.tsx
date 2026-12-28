import {TAG_COLORS, TAG_NAME_MAX_LENGTH, type TagColor} from '@wisp/contracts';

import {ColorChoice} from '@/components/core/color-choice';
import {TextField} from '@/components/core/field';
import {TAG_COLOR_META} from '@/features/banking/utils/tag-color-meta';

import {NAME_PROBLEMS} from './use-tag-failure';

const COLORS = TAG_COLORS.map((value) => ({value, ...TAG_COLOR_META[value]}));

export type TagDraft = {name: string; color: TagColor};

export function TagFields({
  draft: {name, color},
  busy,
  problem,
  autoFocus,
  onName,
  onColor,
  onSubmit,
}: {
  draft: TagDraft;
  busy: boolean;
  problem: string | undefined;
  autoFocus: boolean;
  onName: (name: string) => void;
  onColor: (color: TagColor) => void;
  onSubmit: () => void;
}) {
  return (
    <form
      noValidate
      className='flex flex-col gap-4 pt-1'
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) onSubmit();
      }}
    >
      <TextField
        label='Name'
        value={name}
        maxLength={TAG_NAME_MAX_LENGTH}
        autoComplete='off'
        autoFocus={autoFocus}
        busy={busy}
        refused={problem !== undefined}
        failure={{text: problem, room: NAME_PROBLEMS}}
        onChange={(event) => onName(event.target.value)}
      />
      <ColorChoice
        label='Colour'
        options={COLORS}
        value={color}
        busy={busy}
        onValueChange={onColor}
      />
    </form>
  );
}
