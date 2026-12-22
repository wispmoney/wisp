import {writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../../../packages/contracts/dist');
writeFileSync(resolve(dist, 'package.json'), `${JSON.stringify({type: 'commonjs'})}\n`);
