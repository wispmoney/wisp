import type {TagColor} from '@wisp/contracts';
import {Tag} from 'lucide-react';

import {Mark, type MarkSize} from '@/components/core/mark';

import {TAG_COLOR_META} from '../utils/tag-color-meta';

export function TagMark({color, size = 'choice'}: {color: TagColor; size?: MarkSize}) {
  return (
    <Mark size={size} tone={TAG_COLOR_META[color].color} className='mark-tag' icon={<Tag />} />
  );
}
