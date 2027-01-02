import {ButtonLink} from '@/components/core/button';
import {demoSource} from '@/utils/demo-source';

export const DemoSignUpButton = () => (
  <ButtonLink to='/signup' search={demoSource()}>
    Sign up free
  </ButtonLink>
);
