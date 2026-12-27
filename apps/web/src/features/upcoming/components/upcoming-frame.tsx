import {type ReactNode, useState} from 'react';

import {GroupTop} from '@/components/core/group-top';
import {PageColumns, PageFrame, TitleRow} from '@/components/core/page-columns';
import {type PanelPlace, SidePlace} from '@/components/core/side-place';
import {useWide} from '@/components/core/use-wide';

import {type TitleProps, UpcomingTitle} from './upcoming-title';

export function UpcomingFrame({
  title = {},
  side,
  panel,
  children,
}: {
  title?: TitleProps;
  side?: ReactNode;
  panel?: PanelPlace;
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
          side={
            wide && panel && (side || panel.isOpen) ? <SidePlace list={side} panel={panel} /> : side
          }
          sideLabel={side ? 'Coming up' : 'Details'}
        />
      </PageFrame>
    </div>
  );
}
