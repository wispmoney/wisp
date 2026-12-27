import type {ReactNode} from 'react';

import {PageColumns, PageFrame, UnderTitleRow} from '@/components/core/page-columns';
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
  const heading = <UpcomingTitle {...title} />;
  return (
    <div className='wide:overflow-x-clip'>
      <PageFrame className='mb-6 wide:w-screen' phoneRow={!wide && heading}>
        <PageColumns
          main={<UnderTitleRow title={heading}>{children}</UnderTitleRow>}
          side={
            wide && panel && (side || panel.isOpen) ? <SidePlace list={side} panel={panel} /> : side
          }
          sideLabel={side ? 'Coming up' : 'Details'}
        />
      </PageFrame>
    </div>
  );
}
