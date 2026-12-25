import type {ReactNode} from 'react';

import {PageColumns, PageFrame, TitleRow} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';

import {type TitleProps, UpcomingTitle} from './upcoming-title';

export function UpcomingFrame({
  title = {},
  side,
  children,
}: {
  title?: TitleProps;
  side?: ReactNode;
  children: ReactNode;
}) {
  const wide = useWide();
  const heading = <UpcomingTitle {...title} />;
  return (
    <PageFrame className='mb-6' phoneRow={!wide && heading}>
      <PageColumns
        main={
          <>
            {wide && <TitleRow>{heading}</TitleRow>}
            {children}
          </>
        }
        side={side}
        sideLabel='Coming up'
      />
    </PageFrame>
  );
}
