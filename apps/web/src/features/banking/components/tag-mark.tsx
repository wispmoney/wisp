import type {Tag as TagData} from '@wisp/contracts';
import {Tag} from 'lucide-react';

import {Mark, type MarkSize} from '@/components/core/mark';

import {TAG_COLOR_META} from '../utils/tag-color-meta';

export const TagMark = ({tag, size}: {tag: Pick<TagData, 'color'>; size?: MarkSize}) => (
  <Mark icon={<Tag />} tone={TAG_COLOR_META[tag.color].color} size={size} />
);
