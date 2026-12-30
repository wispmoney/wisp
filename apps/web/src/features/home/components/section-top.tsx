import type {ReactNode} from 'react';

import {HoldRoom} from '@/components/core/hold-room';
import {SectionHeading} from '@/components/core/section-heading';

import {HOME_SECTIONS, type HomeSectionKey} from '../utils/section-names';

type Heading = {title?: ReactNode; note?: ReactNode};

export type SectionTopProps = Heading & {
  part: HomeSectionKey;
  action?: ReactNode;
  headingRoom?: Heading[];
  stands?: boolean;
};

export function SectionTop({part, title, note, action, headingRoom = [], stands}: SectionTopProps) {
  return (
    <HoldRoom
      room={headingRoom.map((heading, index) => (
        <SectionHeading key={index} title={HOME_SECTIONS[part]} action={action} {...heading} />
      ))}
    >
      <div className='grid h-full content-start'>
        <SectionHeading title={title} note={note} action={action} stands={stands} />
      </div>
    </HoldRoom>
  );
}
