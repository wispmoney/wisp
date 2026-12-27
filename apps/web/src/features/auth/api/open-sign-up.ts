import type {Account, EmailVerifyRequest} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {queryClient} from '@/query-client';
import {HttpError, announceAccountChange, api} from '@/utils/api';

import {normalizeEmail} from '../utils/normalize-email';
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
  goesOnIn?: string;
  isNewest: () => boolean;
  close: () => void;
};

let open: OpenSignUp | null = null;

const openFor = (email: string) => (open?.email === normalizeEmail(email) ? open : null);

export const signUpPasswordFor = (email: string) => openFor(email)?.password;

export function rememberSignUpPassword(address: string, password: string) {
  open?.close();
  const email = normalizeEmail(address);
  const {isNewest, release} = takeNewestSignUp(email);
  const signUp: OpenSignUp = {email, password, isConfirming: false, isNewest, close: () => {}};
  const leave = hearSignUpTabs(email, {
    onAsk: (ask) => answer(signUp, ask),
    onAnswer: ({tab, says}) => {
      if (says !== 'confirmed' || signUp.goesOnIn) return;
      endSignUp(signUp, tab);
      void learnLogin();
    },
  });
  signUp.close = () => {
    leave();
    release();
  };
  open = signUp;
}

export const learnLogin = () =>
  queryClient.refetchQueries({queryKey: CURRENT_ACCOUNT_KEY}, {cancelRefetch: false});

function endSignUp(signUp: OpenSignUp, tab: string) {
  signUp.goesOnIn = tab;
  signUp.password = undefined;
}

function answer(signUp: OpenSignUp, {tab, code, askedAt}: SignUpAsk) {
  const {email, password, goesOnIn} = signUp;
  if (!signUp.isNewest()) return;
  if (goesOnIn) return void tellSignUpTabs(email, {tab: goesOnIn, says: 'confirmed'});
  if (password === undefined || Date.now() - askedAt > ASK_LASTS_MS) return;
  void tellSignUpTabs(email, {tab, says: 'confirming'});
  if (!signUp.isConfirming) void confirmForTab(signUp, {email, code, password}, tab);
}

async function confirmForTab(signUp: OpenSignUp, request: EmailVerifyRequest, tab: string) {
  signUp.isConfirming = true;
  try {
    if (await isSomeoneElseLoggedIn(signUp.email))
      return void tellSignUpTabs(signUp.email, {tab, says: 'refused'});
    const account = await confirmSignUp(request, {tab, quiet: true});
    announceAccountChange(account.id);
    void learnLogin();
  } catch {
    void tellSignUpTabs(signUp.email, {tab, says: 'refused'});
  } finally {
    signUp.isConfirming = false;
  }
}

async function isSomeoneElseLoggedIn(email: string) {
  try {
    const account = await api.get<Account>('/accounts/me', {expectUnauthorized: true, quiet: true});
    return normalizeEmail(account.email) !== email;
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) return false;
    throw error;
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
    if (signUp) endSignUp(signUp, tab);
    void tellSignUpTabs(request.email, {tab, says: 'confirmed'});
    return account;
  } finally {
    if (signUp) signUp.isConfirming = false;
  }
}
