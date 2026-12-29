import {z} from 'zod';

import {normalizeEmail} from '@/utils/normalize-email';

import {VERIFICATION_CODE} from '../types/email-verify.dto';

const askSchema = z.object({
  tab: z.uuid(),
  code: z.string().regex(VERIFICATION_CODE),
  askedAt: z.number(),
});
const answerSchema = z.object({
  tab: z.uuid(),
  code: z.string().regex(VERIFICATION_CODE),
  says: z.enum(['confirming', 'refused', 'confirmed']),
});

export type SignUpAsk = z.infer<typeof askSchema>;
export type SignUpAnswer = z.infer<typeof answerSchema>;

async function signUpName(email: string) {
  const address = new TextEncoder().encode(normalizeEmail(email));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', address));
  return `wisp-sign-up:${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export async function doesAnotherTabKnowPassword(email: string) {
  try {
    const name = await signUpName(email);
    const {held = []} = await navigator.locks.query();
    return held.some((lock) => lock.name === name);
  } catch {
    return false;
  }
}

export async function tellSignUpTabs(email: string, message: SignUpAsk | SignUpAnswer) {
  const channel = new BroadcastChannel(await signUpName(email));
  channel.postMessage(message);
  channel.close();
}

type Hears = {onAsk?: (ask: SignUpAsk) => void; onAnswer: (answer: SignUpAnswer) => void};

export function hearSignUpTabs(email: string, {onAsk, onAnswer}: Hears) {
  const left = new AbortController();
  void signUpName(email).then((name) => {
    if (left.signal.aborted) return;
    const channel = new BroadcastChannel(name);
    left.signal.addEventListener('abort', () => channel.close());
    channel.addEventListener('message', ({data}) => {
      const answer = answerSchema.safeParse(data).data;
      if (answer) return onAnswer(answer);
      const ask = askSchema.safeParse(data).data;
      if (ask) onAsk?.(ask);
    });
  });
  return () => left.abort();
}

export function takeNewestSignUp(email: string) {
  let isNewest = false;
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  void signUpName(email)
    .then((name) =>
      navigator.locks.request(name, {steal: true}, () => {
        isNewest = true;
        return released;
      }),
    )
    .catch(() => {})
    .finally(() => (isNewest = false));
  return {isNewest: () => isNewest, release};
}
