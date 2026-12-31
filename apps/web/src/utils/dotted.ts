import {DOT} from '@wisp/contracts';

export {DOT};

export const dotted = (parts: readonly (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(DOT);
