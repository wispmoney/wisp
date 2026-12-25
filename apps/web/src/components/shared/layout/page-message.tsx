import {type ReactNode, useContext} from 'react';

import {FullPageMessage, type PageMessageProps} from '@/components/core/full-page-message';
import {PageFrame} from '@/components/core/page-columns';
import {StateBlock} from '@/components/core/state-block';

import {InAppContext} from './in-app';

export function PageMessage({icon, ...message}: PageMessageProps & {icon: ReactNode}) {
  if (!useContext(InAppContext)) return <FullPageMessage {...message} />;
  return (
    <PageFrame>
      <div className='mx-auto max-w-message'>
        <StateBlock announced titleAs='h1' icon={icon} {...message} />
      </div>
    </PageFrame>
  );
}
