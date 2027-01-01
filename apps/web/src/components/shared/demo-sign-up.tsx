import type {ComponentProps} from 'react';

import {ButtonLink} from '@/components/core/button';
import {demoSource} from '@/utils/demo-source';

export const DemoSignUpButton = (props: Pick<ComponentProps<typeof ButtonLink>, 'width'>) => (
  <ButtonLink to='/signup' search={demoSource()} {...props}>
    Sign up free
  </ButtonLink>
);
