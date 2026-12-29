import {useRouter} from '@tanstack/react-router';
import {ArrowLeft} from 'lucide-react';
import type {MouseEvent} from 'react';

import {IconLink} from '@/components/core/icon-button';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useHistoryStepBack} from '@/hooks/use-history-step-back';
import type {PageLink} from '@/hooks/use-opener';
import {opensNewTab} from '@/utils/opens-new-tab';
import {pageBefore} from '@/utils/page-before';

type BackLinkProps = Pick<PageLink, 'to' | 'search'> & {
  label: string;
  leadsTo?: (search: unknown) => boolean;
};

export function BackLink({label, leadsTo = () => true, ...link}: BackLinkProps) {
  const router = useRouter();
  const accountId = useCurrentAccountId();
  const {stepBackBefore} = useHistoryStepBack();
  const goBack = (event: MouseEvent) => {
    if (opensNewTab(event)) return;
    const before = pageBefore(router.state.location, accountId);
    if (!before || before.path !== link.to || !leadsTo(before.search)) return;
    event.preventDefault();
    stepBackBefore(before.index + 1);
  };
  return <IconLink variant='soft' label={label} icon={<ArrowLeft />} onClick={goBack} {...link} />;
}
