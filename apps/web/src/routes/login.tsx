import {createFileRoute} from '@tanstack/react-router';
import {z} from 'zod';

import {LogInPage} from '@/features/auth/components/login-page';
import {handleUnauthenticatedRedirect} from '@/utils/handle-redirect';
import {isWispAddress} from '@/utils/return-page';
import {sourceTagSearch} from '@/utils/source-tag';

const searchParamsSchema = z.object({
  email: z.string().email().optional().catch(undefined),
  redirect: z.string().refine(isWispAddress).optional().catch(undefined),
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
