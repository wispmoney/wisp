import {createFileRoute} from '@tanstack/react-router';

import {SettingsScreen} from '@/features/settings/components/settings-screen';
import {followMoved, noteOrigin} from '@/features/settings/utils/settings-address';
import {settingsSearchSchema} from '@/features/settings/utils/settings-search';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/settings')({
  staticData: {screen: 'settings'},
  head: pageHead('Settings'),
  component: SettingsScreen,
  validateSearch: settingsSearchSchema,
  beforeLoad: ({context, location}) => {
    followMoved(location);
    handleAuthenticatedRedirect(context, location);
    noteOrigin(location, context.shownLocation());
  },
});
