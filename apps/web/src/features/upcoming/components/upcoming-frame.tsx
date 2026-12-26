import {type ReactNode, type Ref, useState} from 'react';

import {GroupTop} from '@/components/core/group-top';
import {PageColumns, PageFrame, TitleRow} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';

import {type TitleProps, UpcomingTitle} from './upcoming-title';

export type PanelPlace = {ref: Ref<HTMLDivElement>; isOpen: boolean};

function Side({list, panel: {ref, isOpen}}: {list: ReactNode; panel: PanelPlace}) {
  return (
    <div className='grid grid-cols-1 *:col-start-1 *:row-start-1 *:min-w-0'>
      {list && <div className={isOpen ? 'invisible' : undefined}>{list}</div>}
      <div ref={ref} className={isOpen ? 'flex max-h-side-height min-h-0 flex-col' : 'hidden'} />
    </div>
  );
}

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
          side={wide && panel && (side || panel.isOpen) ? <Side list={side} panel={panel} /> : side}
          sideLabel={side ? 'Coming up' : 'Details'}
        />
      </PageFrame>
    </div>
  );
}
