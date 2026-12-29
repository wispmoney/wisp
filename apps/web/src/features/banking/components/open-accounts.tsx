import {TextLink} from '@/components/core/button';

export type MessagePage = 'home' | 'transactions' | 'trends' | 'upcoming' | 'accounts';

export const OpenAccounts = () => <TextLink to='/accounts'>Open Accounts</TextLink>;
