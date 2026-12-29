import {TextLink} from '@/components/core/button';

export type MessagePage = 'home' | 'transactions' | 'trends' | 'upcoming' | 'accounts';

export const OpenAccounts = ({page}: {page?: MessagePage}) => (
  <TextLink to='/accounts' state={{isFromHome: page === 'home'}}>
    Open Accounts
  </TextLink>
);
