import {redirect} from '@tanstack/react-router';

import {keepPageForLogin} from './return-page';
import {sourceTagOf} from './source-tag';

type Context = {
  isAuthenticated: boolean;
  isEmailVerified: boolean;
  isDemo: boolean;
};

export function handleAuthenticatedRedirect(
  context: Context,
  location?: {search: unknown; href: string},
) {
  if (!context.isAuthenticated) {
    if (location) keepPageForLogin(location);
    throw redirect({to: '/login', search: sourceTagOf(location?.search)});
  }
  if (!context.isEmailVerified) {
    throw redirect({to: '/verify-email'});
  }
}

export function handleUnauthenticatedRedirect(context: Context) {
  if (context.isAuthenticated && !context.isDemo) {
    if (context.isEmailVerified) {
      throw redirect({to: '/'});
    }
    throw redirect({to: '/verify-email'});
  }
}
