import {tellsDemoStripHeight} from '@/components/core/demo-strip-height';
import {DemoStripLook} from '@/components/core/demo-strip-look';
import {useIsOnline} from '@/hooks/use-connection';
import {useIsDemo} from '@/hooks/use-current-account';
import {useLeaveDemo} from '@/hooks/use-leave-demo';
import {useNavInPage} from '@/hooks/use-nav-in-page';
import {demoSource} from '@/utils/demo-source';
import {offlineReason} from '@/utils/offline-reason';

export function DemoStrip({place}: {place: 'window' | 'page'}) {
  const isDemo = useIsDemo();
  const isOnline = useIsOnline();
  const isInPage = useNavInPage();
  const {leaveDemo, isLeaving, hasFailed} = useLeaveDemo();
  if (!isDemo || isInPage !== (place === 'page')) return null;
  return (
    <DemoStripLook
      data-demo-strip={place}
      aria-label='Demo'
      ref={place === 'window' ? tellsDemoStripHeight : undefined}
      search={demoSource()}
      isLeaving={isLeaving}
      hasFailed={hasFailed}
      whyOff={isOnline ? undefined : offlineReason('leave')}
      onLeave={leaveDemo}
    />
  );
}
