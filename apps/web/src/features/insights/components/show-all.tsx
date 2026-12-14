import {ListFooterButton} from '@/components/shared/load-more';

import {TOP_ROWS} from '../utils/use-show-all';

export function ShowAll({
  count,
  things,
  onShow,
}: {
  count: number;
  things: string;
  /** Left out while the rows load, which keeps the button's room without showing it. */
  onShow?: (fromKeyboard: boolean) => void;
}) {
  if (count <= TOP_ROWS) return null;
  return (
    <div aria-hidden={!onShow || undefined} className={onShow ? 'mt-1' : 'invisible mt-1'}>
      <ListFooterButton onClick={({detail}) => onShow?.(detail === 0)}>
        All {count.toLocaleString()} {things}
      </ListFooterButton>
    </div>
  );
}
