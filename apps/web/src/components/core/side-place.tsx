import type {ReactNode, Ref} from 'react';

export type PanelPlace = {ref?: Ref<HTMLDivElement>; isOpen: boolean; content?: ReactNode};

export function SidePlace({
  list,
  panel: {ref, isOpen, content},
}: {
  list: ReactNode;
  panel: PanelPlace;
}) {
  return (
    <div className='grid grid-cols-1 *:col-start-1 *:row-start-1 *:min-w-0'>
      {list && <div className={isOpen ? 'invisible' : undefined}>{list}</div>}
      <div
        ref={ref}
        className={
          isOpen
            ? 'sticky top-page-top flex max-h-side-height min-h-0 flex-col self-start has-data-fills:h-side-height'
            : 'hidden'
        }
      >
        {content}
      </div>
    </div>
  );
}
