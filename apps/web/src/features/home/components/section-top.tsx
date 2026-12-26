import type {ReactNode} from 'react';

import {HoldRoom} from '@/components/core/hold-room';
import {SectionHeading} from '@/components/core/section-heading';

import {HOME_SECTIONS, type HomeSectionKey} from '../utils/section-names';

type Heading = {title?: ReactNode; note?: ReactNode};

export type SectionTopProps = Heading & {
  part: HomeSectionKey;
  action?: ReactNode;
  headingRoom?: Heading[];
};

export function SectionTop({part, title, note, action, headingRoom = []}: SectionTopProps) {
  return (
    <HoldRoom
      room={headingRoom.map((heading, index) => (
        <SectionHeading key={index} title={HOME_SECTIONS[part]} action={action} {...heading} />
      ))}
    >
      <div className='grid h-full content-center'>
        <SectionHeading title={title} note={note} action={action} />
      </div>
    </HoldRoom>
  );
}
