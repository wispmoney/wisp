import {z} from 'zod';

import {VERIFICATION_CODE} from '../types/email-verify.dto';
import {normalizeEmail} from './sign-up-password';

const messageSchema = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('confirm'), tab: z.uuid(), code: z.string().regex(VERIFICATION_CODE)}),
  z.object({kind: z.literal('confirming')}),
  z.object({kind: z.literal('refused')}),
  z.object({kind: z.literal('confirmed'), tab: z.uuid()}),
]);

export type SignUpTabMessage = z.infer<typeof messageSchema>;

async function signUpName(email: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(normalizeEmail(email)),
  );
  return `wisp-sign-up:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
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

type SignUpTab = {
  knowsPassword: boolean;
  onJoined: () => void;
  onMessage: (message: SignUpTabMessage) => void;
};

export function joinSignUpTabs(email: string, {knowsPassword, onJoined, onMessage}: SignUpTab) {
  let channel: BroadcastChannel | undefined;
  let answers = false;
  let left = false;
  let release = () => {};

  const answerAsNewestSignUp = (name: string) =>
    navigator.locks
      .request(name, {steal: true}, () => {
        if (left) return;
        answers = true;
        return new Promise<void>((resolve) => (release = resolve));
      })
      .catch(() => {})
      .finally(() => (answers = false));

  void signUpName(email).then((name) => {
    if (left) return;
    channel = new BroadcastChannel(name);
    channel.addEventListener('message', ({data}) => {
      const message = messageSchema.safeParse(data).data;
      if (message && (message.kind !== 'confirm' || answers)) onMessage(message);
    });
    if (knowsPassword) void answerAsNewestSignUp(name);
    onJoined();
  });

  return {
    tell: (message: SignUpTabMessage) => channel?.postMessage(message),
    leave: () => {
      left = true;
      release();
      channel?.close();
    },
  };
}
