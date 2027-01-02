import {readStorage} from './storage';
import {DEMO_KEY} from './storage-keys';

export const hadDemo = () => readStorage('local', DEMO_KEY) !== null;
