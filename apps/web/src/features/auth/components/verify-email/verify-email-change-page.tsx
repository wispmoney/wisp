import {useNavigate} from '@tanstack/react-router';
import {useEffect, useRef} from 'react';

import {useVerifyEmailChange} from '../../api/use-verify-email-change';
import type {TokenSearchParams} from '../../types/token.dto';

type VerifyEmailChangePageProps = {search: TokenSearchParams};

export function VerifyEmailChangePage({search}: VerifyEmailChangePageProps) {
  const navigate = useNavigate();
  const {token, email} = search;
  const {verifyEmailChange} = useVerifyEmailChange();
  const hasStarted = useRef(false);

  useEffect(() => {
    // React: StrictMode runs effects twice in development.
    if (hasStarted.current || !token || !email) return;
    hasStarted.current = true;

    verifyEmailChange({token, email});
    void navigate({to: '/settings/profile', replace: true});
  }, [email, navigate, token, verifyEmailChange]);

  return null;
}
