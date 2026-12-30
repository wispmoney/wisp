import type {ReactNode} from 'react';

import {EmptyTextRoom} from '@/components/core/empty-text';
import {HoldRoom} from '@/components/core/hold-room';

import {LONGEST_EMPTY} from '../utils/empty-period';

const EMPTY_ROOM = LONGEST_EMPTY.map((words) => <EmptyTextRoom key={words.title} {...words} />);

export const ReadingHead = ({children}: {children: ReactNode}) => (
  <HoldRoom room={EMPTY_ROOM}>{children}</HoldRoom>
);
