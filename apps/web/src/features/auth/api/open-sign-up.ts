import type {Account, EmailVerifyRequest} from '@wisp/contracts';
import {useSyncExternalStore} from 'react';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {endExpiredSession, queryClient} from '@/query-client';
import {announceAccountChange, api} from '@/utils/api';
import {normalizeEmail} from '@/utils/normalize-email';
import {HttpError} from '@/utils/request-errors';
import {onSessionEnd} from '@/utils/session-end';

import {
  type SignUpAsk,
  hearSignUpTabs,
  takeNewestSignUp,
  tellSignUpTabs,
} from '../utils/sign-up-tabs';

const ASK_LASTS_MS = 2000;

type OpenSignUp = {
  email: string;
  password?: string;
  isConfirming: boolean;
  confirmed?: {tab: string; code: string};
  isNewest: () => boolean;
  close: () => void;
};

let open: OpenSignUp | null = null;
const followers = new Set<() => void>();

function follow(onChange: () => void) {
  followers.add(onChange);
  return () => void followers.delete(onChange);
}

const tellFollowers = () => followers.forEach((onChange) => onChange());

function setOpen(signUp: OpenSignUp | null) {
  open = signUp;
  tellFollowers();
}

const openFor = (email: string) => (open?.email === normalizeEmail(email) ? open : null);

export const signUpPasswordFor = (email: string) => openFor(email)?.password;

export const useIsPasswordRemembered = (email: string) =>
  useSyncExternalStore(follow, () => signUpPasswordFor(email) !== undefined);

function closeSignUp() {
  open?.close();
  setOpen(null);
}

onSessionEnd(closeSignUp);

export function rememberSignUpPassword(address: string, password: string) {
  closeSignUp();
  const email = normalizeEmail(address);
  const {isNewest, release} = takeNewestSignUp(email);
  const signUp: OpenSignUp = {email, password, isConfirming: false, isNewest, close: () => {}};
  const leave = hearSignUpTabs(email, {
    onAsk: (ask) => answer(signUp, ask),
    onAnswer: ({tab, code, says}) => {
      if (says !== 'confirmed' || signUp.confirmed) return;
      endWith(signUp, {tab, code});
      void learnLogin().finally(tellFollowers);
    },
  });
  signUp.close = () => {
    signUp.password = undefined;
    leave();
    release();
  };
  setOpen(signUp);
}

export const learnLogin = () =>
  queryClient.refetchQueries({queryKey: CURRENT_ACCOUNT_KEY}, {cancelRefetch: false});

function endWith(signUp: OpenSignUp, confirmed: OpenSignUp['confirmed']) {
  signUp.confirmed = confirmed;
  signUp.password = undefined;
}

function answer(signUp: OpenSignUp, {tab, code, askedAt}: SignUpAsk) {
  const {email, password, confirmed} = signUp;
  if (!signUp.isNewest()) return;
  if (confirmed?.code === code)
    return void tellSignUpTabs(email, {tab: confirmed.tab, code, says: 'confirmed'});
  if (password === undefined || Date.now() - askedAt > ASK_LASTS_MS) return;
  void tellSignUpTabs(email, {tab, code, says: 'confirming'});
  if (!signUp.isConfirming) void confirmForTab(signUp, code, tab);
}

async function confirmForTab(signUp: OpenSignUp, code: string, tab: string) {
  signUp.isConfirming = true;
  try {
    const isRefused = await mayNotConfirm(signUp.email);
    const {email, password} = signUp;
    if (isRefused || password === undefined)
      return void tellSignUpTabs(email, {tab, code, says: 'refused'});
    const account = await confirmSignUp({email, code, password}, {tab, quiet: true});
    announceAccountChange(account.id);
    void learnLogin().finally(tellFollowers);
  } catch {
    void tellSignUpTabs(signUp.email, {tab, code, says: 'refused'});
  } finally {
    signUp.isConfirming = false;
  }
}

async function mayNotConfirm(email: string) {
  try {
    const account = await api.get<Account>('/accounts/me', {expectUnauthorized: true, quiet: true});
    return account.email === null || normalizeEmail(account.email) !== email;
  } catch (error) {
    if (!(error instanceof HttpError && error.status === 401)) throw error;
    const hasSessionEnded = !!queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
    if (hasSessionEnded) endExpiredSession();
    return hasSessionEnded;
  }
}

export async function confirmSignUp(
  request: EmailVerifyRequest,
  {tab, quiet}: {tab: string; quiet?: boolean},
) {
  const signUp = openFor(request.email);
  if (signUp) signUp.isConfirming = true;
  try {
    const account = await api.post<Account>('/auth/signup/verify', request, {
      quiet,
      failsInPlace: true,
    });
    if (signUp) endWith(signUp, {tab, code: request.code});
    void tellSignUpTabs(request.email, {tab, code: request.code, says: 'confirmed'});
    return account;
  } finally {
    if (signUp) signUp.isConfirming = false;
  }
}
