import {type SourceTagSearch, sourceTagOf} from './source-tag';
import {readStorage, writeStorage} from './storage';
import {DEMO_SOURCE_KEY} from './storage-keys';

export function keepDemoSource(tag: SourceTagSearch) {
  const isTagged = Object.values(tag).some((value) => value !== undefined);
  writeStorage('local', DEMO_SOURCE_KEY, isTagged ? JSON.stringify(tag) : null);
}

export const demoSource = (): SourceTagSearch =>
  sourceTagOf(JSON.parse(readStorage('local', DEMO_SOURCE_KEY) ?? '{}'));
