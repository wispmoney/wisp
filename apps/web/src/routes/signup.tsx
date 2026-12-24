import {createFileRoute} from '@tanstack/react-router';
import {z} from 'zod';

import {SignUpPage} from '@/features/auth/components/signup-page';
import {handleUnauthenticatedRedirect} from '@/utils/handle-redirect';
import {sourceTagSearch} from '@/utils/source-tag';

export const Route = createFileRoute('/signup')({
  component: SignUp,
  validateSearch: z.object(sourceTagSearch),
  beforeLoad: ({context}) => {
    handleUnauthenticatedRedirect(context);
  },
});

function SignUp() {
  return <SignUpPage search={Route.useSearch()} />;
}
