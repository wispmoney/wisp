import {EmptyText} from '@/components/core/empty-text';

import {type MessagePage, OpenAccounts} from './open-accounts';

const TITLE = 'All your accounts are hidden';

export const AllHiddenMessage = ({page}: {page: MessagePage}) =>
  page === 'accounts' ? (
    <EmptyText size='page' title={TITLE} detail='Show one to see its balance here.' />
  ) : (
    <EmptyText
      size='page'
      title={TITLE}
      detail='Show one to see its figures here.'
      step={<OpenAccounts page={page} />}
    />
  );
