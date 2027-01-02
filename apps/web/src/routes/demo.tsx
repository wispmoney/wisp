import {createFileRoute, redirect} from '@tanstack/react-router';
import {z} from 'zod';

import {DemoPage} from '@/features/auth/components/demo-page';
import {isWispAddress} from '@/utils/return-page';
import {sourceTagSearch} from '@/utils/source-tag';

export const Route = createFileRoute('/demo')({
  component: Demo,
  validateSearch: z.object({
    ended: z.boolean().optional().catch(undefined),
    redirect: z.string().refine(isWispAddress).optional().catch(undefined),
    ...sourceTagSearch,
  }),
  beforeLoad: ({context}) => {
    if (context.isDemo) throw redirect({to: '/', replace: true});
  },
});

function Demo() {
  return <DemoPage search={Route.useSearch()} />;
}
