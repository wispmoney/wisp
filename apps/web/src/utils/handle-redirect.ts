import {redirect} from '@tanstack/react-router';

import {keepFirstReturnPage} from './return-page';
import {sourceTagOf} from './source-tag';

type Context = {
  isAuthenticated: boolean;
  isEmailVerified: boolean;
};

export function handleAuthenticatedRedirect(
  context: Context,
  location?: {search: unknown; href: string; maskedLocation?: {href: string}},
) {
  if (!context.isAuthenticated) {
    if (location) keepFirstReturnPage(location);
    throw redirect({to: '/login', search: sourceTagOf(location?.search)});
  }
  if (!context.isEmailVerified) {
    throw redirect({to: '/verify-email'});
  }
}

export function handleUnauthenticatedRedirect(context: Context) {
  if (context.isAuthenticated) {
    if (context.isEmailVerified) {
      throw redirect({to: '/'});
    }
    throw redirect({to: '/verify-email'});
  }
}
