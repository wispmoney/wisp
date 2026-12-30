import {formatCount} from './count';

export const countLabel = (count: number, one: string, many = `${one}s`) =>
  `${formatCount(count)}\u00a0${count === 1 ? one : many}`;
