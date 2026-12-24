import {createFileRoute} from '@tanstack/react-router';
import {z} from 'zod';

import {LogInPage} from '@/features/auth/components/login-page';
import {handleUnauthenticatedRedirect} from '@/utils/handle-redirect';
import {sourceTagSearch} from '@/utils/source-tag';

const SAME_ORIGIN_PATH = /^\/(?![/\\])/;

const searchParamsSchema = z.object({
  showVerifyMessage: z.boolean().optional(),
  email: z.string().email().optional().catch(undefined),
  redirect: z.string().regex(SAME_ORIGIN_PATH).optional().catch(undefined),
  ...sourceTagSearch,
});

export const Route = createFileRoute('/login')({
  component: LogIn,
  validateSearch: searchParamsSchema,
  beforeLoad: ({context}) => {
    handleUnauthenticatedRedirect(context);
  },
});

function LogIn() {
  return <LogInPage search={Route.useSearch()} />;
}
