import {useMutation, useQueryClient} from '@tanstack/react-query';
import {useNavigate, useRouter} from '@tanstack/react-router';
import type {Account, EmailVerifyRequest} from '@wisp/contracts';
import {useCallback, useEffect, useEffectEvent, useState} from 'react';

import {focusPageHeading} from '@/components/shared/page-status';
import {CURRENT_ACCOUNT_KEY, isInSetup, useCurrentAccount} from '@/hooks/use-current-account';
import {signIn} from '@/query-client';
import {api} from '@/utils/api';
import {normalizeEmail} from '@/utils/normalize-email';
import {type HttpError} from '@/utils/request-errors';

import {type SignUpAnswer, hearSignUpTabs, tellSignUpTabs} from '../utils/sign-up-tabs';
import {
  confirmSignUp,
  learnLogin,
  signUpPasswordFor,
  useIsPasswordRemembered,
} from './open-sign-up';

const ASK_AGAIN_MS = 1000;
const ANSWER_WAIT_MS = {answer: 1000, result: 10_000};

export const firstPageOf = (account: Account | null | undefined) =>
  isInSetup(account) ? '/add-data' : '/';

export const useContinueVerified = () => {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return useCallback(async () => {
    router.update({
      context: {...router.options.context, isAuthenticated: true, isEmailVerified: true},
    });
    await queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
    const account = queryClient.getQueryData<Account>(CURRENT_ACCOUNT_KEY);
    await navigate({to: firstPageOf(account), replace: true});
    focusPageHeading();
  }, [navigate, queryClient, router]);
};

type VerifyEmailVariables = Omit<EmailVerifyRequest, 'password'> & {
  typedPassword: string;
  quiet?: boolean;
};

async function readLogin() {
  const account = await api
    .get<Account>('/accounts/me', {expectUnauthorized: true, quiet: true})
    .catch(() => null);
  return account?.isEmailVerified ? account : null;
}

type SignUpConfirmation = {email?: string; linkCode?: string; asksOtherTab: boolean};

export function useVerifyEmail({email = '', linkCode, asksOtherTab}: SignUpConfirmation) {
  const continueVerified = useContinueVerified();
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const [openedSignedOut] = useState(!currentAccount || currentAccount.isDemo);
  const [thisTab] = useState(() => crypto.randomUUID());
  const [waitsFor, setWaitsFor] = useState<keyof typeof ANSWER_WAIT_MS | null>(
    asksOtherTab ? 'answer' : null,
  );
  const [wasRefused, setRefused] = useState(false);
  const [isContinuing, setContinuing] = useState(false);
  const [otherTabGoesOn, setOtherTabGoesOn] = useState(false);
  const isRemembered = useIsPasswordRemembered(email);

  const {
    mutate: verifyEmail,
    isPending,
    variables: sent,
  } = useMutation<Account, HttpError, VerifyEmailVariables>({
    mutationFn: ({typedPassword, quiet, ...request}) => {
      const password = signUpPasswordFor(request.email) ?? typedPassword;
      return confirmSignUp({...request, password}, {tab: thisTab, quiet});
    },
    onSuccess: async (account) => {
      signIn(account);
      await continueVerified();
    },
  });
  const knowsPassword = isRemembered || (isPending && !sent.typedPassword);
  const isGoingOn = isPending || isContinuing;

  const goOnHere = async () => {
    setContinuing(true);
    const account = await readLogin();
    if (account) {
      signIn(account);
      await continueVerified();
    } else {
      setOtherTabGoesOn(true);
      setContinuing(false);
    }
  };

  const stayBehind = async (code: string) => {
    if (linkCode && linkCode !== code) {
      const account = await readLogin();
      if (!account?.email || normalizeEmail(account.email) !== normalizeEmail(email)) return;
    }
    setOtherTabGoesOn(true);
    void learnLogin();
  };

  const onAnswer = useEffectEvent(({tab, code, says}: SignUpAnswer) => {
    if (says === 'confirmed' && tab !== thisTab) return void stayBehind(code);
    if (tab !== thisTab || isGoingOn) return;
    if (says === 'confirmed') void goOnHere();
    else if (says === 'confirming') setWaitsFor((current) => current && 'result');
    else {
      setWaitsFor(null);
      setRefused(true);
    }
  });
  useEffect(() => {
    if (email) return hearSignUpTabs(email, {onAnswer: (answer) => onAnswer(answer)});
  }, [email]);

  const asks = !knowsPassword && !wasRefused && !isGoingOn && !otherTabGoesOn;
  useEffect(() => {
    if (!email || !linkCode || !asks) return;
    const ask = () =>
      void tellSignUpTabs(email, {tab: thisTab, code: linkCode, askedAt: Date.now()});
    ask();
    const timer = window.setInterval(ask, ASK_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [asks, email, linkCode, thisTab]);

  useEffect(() => {
    if (!waitsFor) return;
    const timer = window.setTimeout(() => setWaitsFor(null), ANSWER_WAIT_MS[waitsFor]);
    return () => window.clearTimeout(timer);
  }, [waitsFor]);

  const foundConfirmed =
    openedSignedOut &&
    !!currentAccount?.email &&
    currentAccount.isEmailVerified &&
    normalizeEmail(currentAccount.email) === normalizeEmail(email);

  return {
    verifyEmail,
    isPending,
    knowsPassword,
    isAskingOtherTab: waitsFor !== null || isContinuing,
    isLeftBehind: !isGoingOn && (otherTabGoesOn || (foundConfirmed && !waitsFor)),
    canBeConfirmedElsewhere: !openedSignedOut && !isGoingOn && !otherTabGoesOn,
  };
}
