import {Button, InlineLink} from '@/components/core/button';
import {tellsDemoStripHeight} from '@/components/core/demo-strip-height';
import {DEMO_LEAVE, DEMO_SIGN_UP, DemoStripLook} from '@/components/core/demo-strip-look';
import {useIsDemo} from '@/hooks/use-current-account';
import {useLeaveDemo} from '@/hooks/use-leave-demo';
import {useNavInPage} from '@/hooks/use-nav-in-page';
import {demoSource} from '@/utils/demo-source';

export function DemoStrip({place}: {place: 'window' | 'page'}) {
  const isDemo = useIsDemo();
  const isInPage = useNavInPage();
  const {leaveDemo, isLeaving, hasFailed} = useLeaveDemo();
  if (!isDemo || isInPage !== (place === 'page')) return null;
  return (
    <DemoStripLook
      data-demo-strip={place}
      aria-label='Demo'
      ref={place === 'window' ? tellsDemoStripHeight : undefined}
    >
      <InlineLink to='/signup' search={demoSource()} className={DEMO_SIGN_UP}>
        Sign up free
      </InlineLink>
      <Button
        variant='inline'
        className={DEMO_LEAVE}
        busy={isLeaving}
        failed={hasFailed}
        onClick={leaveDemo}
      >
        Leave demo
      </Button>
    </DemoStripLook>
  );
}
