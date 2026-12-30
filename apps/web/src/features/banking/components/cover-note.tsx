import {useLocalDate} from '@/hooks/use-local-date';

import {type PartlyCovered, coverNote} from '../utils/scope-notes';
import {AccountsButton} from './accounts-button';

export function CoverNote({
  names,
  opens = true,
  ...covered
}: PartlyCovered & {names: (id: string) => string; opens?: boolean}) {
  const note = coverNote(covered, names, useLocalDate());
  if (!note?.groups || !opens) return note?.words;
  return (
    <span className='inline-flex max-w-full items-center pointer-coarse:min-h-link'>
      <AccountsButton bleeds='words' title={note.words} names={names} groups={note.groups} />
    </span>
  );
}
