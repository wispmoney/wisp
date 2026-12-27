import {useMutation, useQueryClient} from '@tanstack/react-query';
import {useNavigate, useRouter} from '@tanstack/react-router';
import type {Account, EmailVerifyRequest} from '@wisp/contracts';
import {useCallback, useEffect, useEffectEvent, useRef, useState} from 'react';

import {CURRENT_ACCOUNT_KEY, useCurrentAccount} from '@/hooks/use-current-account';
import {signIn} from '@/query-client';
import {HttpError, announceAccountChange, api} from '@/utils/api';

import {forgetSignUpPassword, normalizeEmail, signUpPasswordFor} from '../utils/sign-up-password';
import {type SignUpTabMessage, joinSignUpTabs} from '../utils/sign-up-tabs';

const VERIFY_EMAIL_MUTATION_KEY = ['verify-email'];
const ANSWER_WAIT_MS = {asked: 1000, confirming: 10_000};

export const useContinueVerified = () => {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return useCallback(async () => {
    router.update({
      context: {...router.options.context, isAuthenticated: true, isEmailVerified: true},
    });
    await queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
    await navigate({to: '/', replace: true});
  }, [navigate, queryClient, router]);
};

type VerifyEmailVariables = EmailVerifyRequest & {quiet?: boolean; forTab?: string};

type SignUpConfirmation = {email?: string; linkCode?: string; asksOtherTab: boolean};

export function useVerifyEmail({email = '', linkCode, asksOtherTab}: SignUpConfirmation) {
  const queryClient = useQueryClient();
  const continueVerified = useContinueVerified();
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const [openedSignedOut] = useState(!currentAccount);
  const [thisTab] = useState(() => crypto.randomUUID());
  const [asking, setAsking] = useState<keyof typeof ANSWER_WAIT_MS | null>(
    asksOtherTab ? 'asked' : null,
  );
  const [isContinuing, setContinuing] = useState(false);
  const [otherTabGoesOn, setOtherTabGoesOn] = useState(false);
  const tabs = useRef<ReturnType<typeof joinSignUpTabs>>(null);
  const rememberedPassword = signUpPasswordFor(email);

  const {mutate: verifyEmail, isPending} = useMutation<Account, HttpError, VerifyEmailVariables>({
    mutationKey: VERIFY_EMAIL_MUTATION_KEY,
    mutationFn: async ({email, code, password, quiet}) => {
      return await api.post<Account>(
        '/auth/signup/verify',
        {email, code, password} satisfies EmailVerifyRequest,
        {quiet, failsInPlace: true},
      );
    },
    onSuccess: async (account, {forTab = thisTab}) => {
      tabs.current?.tell({kind: 'confirmed', tab: forTab});
      forgetSignUpPassword();
      if (forTab !== thisTab) {
        announceAccountChange(account.id);
        setOtherTabGoesOn(true);
        return;
      }
      signIn(account);
      await continueVerified();
    },
    onError: () => tabs.current?.tell({kind: 'refused'}),
  });

  const goOnHere = async () => {
    setContinuing(true);
    setAsking(null);
    const account = await api
      .get<Account>('/accounts/me', {expectUnauthorized: true, quiet: true})
      .catch(() => null);
    if (account?.isEmailVerified) {
      signIn(account);
      await continueVerified();
    } else {
      setOtherTabGoesOn(true);
      setContinuing(false);
    }
  };

  const onJoined = useEffectEvent(() => {
    if (asking && linkCode) tabs.current?.tell({kind: 'confirm', tab: thisTab, code: linkCode});
  });

  const onMessage = useEffectEvent((message: SignUpTabMessage) => {
    if (message.kind === 'confirm') {
      const password = signUpPasswordFor(email);
      if (password === undefined) return;
      tabs.current?.tell({kind: 'confirming'});
      if (queryClient.isMutating({mutationKey: VERIFY_EMAIL_MUTATION_KEY})) return;
      verifyEmail({email, code: message.code, password, quiet: true, forTab: message.tab});
    } else if (message.kind === 'confirming') setAsking((current) => current && 'confirming');
    else if (message.kind === 'refused') setAsking(null);
    else if (message.tab === thisTab) void goOnHere();
    else setOtherTabGoesOn(true);
  });

  const knowsPassword = rememberedPassword !== undefined;
  useEffect(() => {
    if (!email) return;
    const joined = joinSignUpTabs(email, {
      knowsPassword,
      onJoined: () => onJoined(),
      onMessage: (message) => onMessage(message),
    });
    tabs.current = joined;
    return () => joined.leave();
  }, [email, knowsPassword]);

  useEffect(() => {
    if (!asking) return;
    const timer = window.setTimeout(() => setAsking(null), ANSWER_WAIT_MS[asking]);
    return () => window.clearTimeout(timer);
  }, [asking]);

  const foundConfirmed =
    openedSignedOut &&
    !!currentAccount?.isEmailVerified &&
    normalizeEmail(currentAccount.email) === normalizeEmail(email);
  const isGoingOn = isPending || isContinuing;

  return {
    verifyEmail,
    isPending,
    rememberedPassword,
    isAskingOtherTab: asking !== null || isContinuing,
    isLeftBehind: !isGoingOn && (otherTabGoesOn || (foundConfirmed && !asking)),
    canBeConfirmedElsewhere: !openedSignedOut && !isGoingOn && !otherTabGoesOn,
  };
}
