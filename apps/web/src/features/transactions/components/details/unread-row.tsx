import type {ReactNode} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {RowLine} from '@/components/core/row';
import type {Failure} from '@/hooks/use-held-failure';

export function HeldDetail({room, children}: {room: string[]; children: ReactNode}) {
  return (
    <HoldRoom as='text' room={room}>
      {children}
    </HoldRoom>
  );
}

export function UnreadRow({
  title,
  words,
  room = [words],
  loading,
  failure,
  failed,
}: {
  title: string;
  words: string;
  room?: string[];
  loading?: string;
  failure?: Failure;
  failed?: string;
}) {
  const line = {
    look: 'ruled',
    title,
    detail: (
      <HeldDetail room={room}>
        <WordBone words={words} />
      </HeldDetail>
    ),
  } as const;
  if (failure && failed)
    return (
      <RowLine
        {...line}
        over={<FailedLoad size='line' isInRow title={failed} failure={failure} />}
      />
    );
  if (!loading) return <RowLine {...line} />;
  return (
    <div role='status' aria-label={loading}>
      <RowLine {...line} />
    </div>
  );
}
