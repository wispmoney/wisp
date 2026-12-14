import {createFileRoute} from '@tanstack/react-router';

import {openSettingsOverPage} from '@/features/settings/utils/settings-address';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';

/** Settings is a dialog over a page (`features/settings/components/settings-dialog.tsx`); its addresses open it. */
export const Route = createFileRoute('/settings')({
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
    openSettingsOverPage(location);
  },
});
