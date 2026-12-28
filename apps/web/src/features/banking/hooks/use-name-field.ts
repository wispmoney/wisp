import {useState} from 'react';

import {withoutAccountNumbers} from '@/utils/account-numbers';

// apps/web/docs/frontend-conventions.md, "Hidden amounts": a masked name is never sent, its field masks only while unedited.
export function useNameField(name: string) {
  const [isEditing, setIsEditing] = useState(false);
  return {
    value: isEditing ? name : withoutAccountNumbers(name),
    onFocus: () => setIsEditing(true),
    onBlur: () => setIsEditing(false),
  };
}
