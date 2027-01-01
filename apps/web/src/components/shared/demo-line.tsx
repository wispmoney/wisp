import {InlineLink} from '@/components/core/button';
import {DemoRow} from '@/components/core/demo-row';
import {demoSource} from '@/utils/demo-source';

export const DemoLine = () => (
  <DemoRow>
    <InlineLink to='/signup' search={demoSource()} isAlone>
      Sign up free
    </InlineLink>
  </DemoRow>
);
