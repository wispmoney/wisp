import type {FailureInPlace} from './gives-way';

const COPY_REFUSED = "Couldn't copy. Select it and copy it yourself.";

export const copyFailure = (refused: boolean): FailureInPlace => ({
  text: refused ? COPY_REFUSED : undefined,
  room: [COPY_REFUSED],
});
