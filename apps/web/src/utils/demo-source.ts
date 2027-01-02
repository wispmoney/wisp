import {type SourceTagSearch, sourceTagOf} from './source-tag';
import {readStorage, writeStorage} from './storage';
import {DEMO_KEY} from './storage-keys';

export function rememberDemo(source: SourceTagSearch) {
  const before = readStorage('local', DEMO_KEY);
  writeStorage('local', DEMO_KEY, JSON.stringify(source));
  return {
    isFirst: before === null,
    undo: () => void writeStorage('local', DEMO_KEY, before),
  };
}

export const forgetDemo = () => writeStorage('local', DEMO_KEY, null);

export const demoSource = (): SourceTagSearch =>
  sourceTagOf(JSON.parse(readStorage('local', DEMO_KEY) ?? '{}'));
