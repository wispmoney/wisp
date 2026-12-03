import {redirect} from '@tanstack/react-router';

import {sourceTagOf} from '@/features/auth/types/source-tag';

type Context = {
  isAuthenticated: boolean;
  isEmailVerified: boolean;
};

export function handleAuthenticatedRedirect(context: Context, location?: {search: unknown}) {
  if (!context.isAuthenticated) {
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
