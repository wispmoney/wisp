import {type ReactNode, useState} from 'react';

import {GroupTop} from '@/components/core/group-top';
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
  const [titleRow, setTitleRow] = useState<HTMLElement | null>(null);
  const heading = <UpcomingTitle {...title} />;
  return (
    <div className='wide:overflow-x-clip'>
      <PageFrame className='mb-6 wide:w-screen' phoneRow={!wide && heading}>
        <PageColumns
          main={
            <>
              {wide && <TitleRow ref={setTitleRow}>{heading}</TitleRow>}
              <GroupTop below={titleRow}>{children}</GroupTop>
            </>
          }
          side={side}
          sideLabel='Coming up'
        />
      </PageFrame>
    </div>
  );
}
