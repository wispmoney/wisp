import {type SourceTagSearch, sourceTagOf} from './source-tag';
import {readStorage, writeStorage} from './storage';
import {DEMO_KEY} from './storage-keys';

export const rememberDemo = (source: SourceTagSearch) =>
  writeStorage('local', DEMO_KEY, JSON.stringify(source));

export const forgetDemo = () => writeStorage('local', DEMO_KEY, null);

export const hadDemo = () => readStorage('local', DEMO_KEY) !== null;

export const demoSource = (): SourceTagSearch =>
  sourceTagOf(JSON.parse(readStorage('local', DEMO_KEY) ?? '{}'));
