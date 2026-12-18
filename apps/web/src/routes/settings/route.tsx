import {createFileRoute} from '@tanstack/react-router';

import {openSettingsOverPage} from '@/features/settings/utils/settings-address';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';

export const Route = createFileRoute('/settings')({
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
    openSettingsOverPage(location);
  },
});
