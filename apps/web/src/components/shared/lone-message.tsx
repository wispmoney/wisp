import type {ReactNode} from 'react';

import {MessagePlace} from './message-place';

export const LoneMessage = ({children}: {children: ReactNode}) => (
  <MessagePlace className='pt-message-top pb-8'>{children}</MessagePlace>
);

export const MessageAbove = ({children}: {children: ReactNode}) => (
  <MessagePlace className='pt-2 pb-8'>{children}</MessagePlace>
);
